import { Array, Effect, FileSystem, Option, type PlatformError, type Scope, String } from "effect"
import { type ChildProcessSpawner, CommandLine } from "effect/process"
import { GIT_TIMEOUT } from "./constants.ts"
import { type CommandError, GitError, NotARepositoryError } from "./errors.ts"
import { Paths } from "./paths.ts"
import { run } from "./process.ts"

export interface Commit {
  readonly hash: string
  readonly subject: string
}

export interface RepositoryState {
  readonly head: Option.Option<Commit>
  readonly status: string
}

/** The state plus every file's content, as a git tree, and what is staged: a status alone misses edits to changed files. */
export interface Snapshot extends RepositoryState {
  readonly tree: string
  readonly staged: string
}

export interface Snapshots {
  readonly take: Effect.Effect<Snapshot, GitError | CommandError, ChildProcessSpawner.ChildProcessSpawner>
  readonly changedFiles: (
    before: Snapshot,
    after: Snapshot,
  ) => Effect.Effect<ReadonlyArray<string>, GitError | CommandError, ChildProcessSpawner.ChildProcessSpawner>
}

const git = Effect.fn("git")(function* (
  root: string,
  args: ReadonlyArray<string>,
  env: Readonly<Record<string, string>> = {},
): Effect.fn.Return<string, GitError | CommandError, ChildProcessSpawner.ChildProcessSpawner> {
  // Looking at the repository under review neither rewrites its index nor runs its hooks.
  const command = ["--no-optional-locks", "-c", "core.hooksPath=/dev/null", "-C", root, ...args]
  const ran = yield* run("git", command, { timeout: GIT_TIMEOUT, env })
  if (ran.exitCode !== 0) {
    return yield* new GitError({ command: CommandLine.display(["git", ...args]), detail: String.trim(ran.stderr) })
  }
  return ran.stdout
})

export const repositoryRoot = Effect.fn("git.repositoryRoot")(function* (
  path: string,
): Effect.fn.Return<string, NotARepositoryError | CommandError, ChildProcessSpawner.ChildProcessSpawner> {
  const root = yield* git(path, ["rev-parse", "--show-toplevel"]).pipe(
    Effect.catchTag("GitError", () => Effect.fail(new NotARepositoryError({ path }))),
  )
  return String.trimEnd(root)
})

const headCommit = Effect.fn("git.headCommit")(function* (
  root: string,
): Effect.fn.Return<Option.Option<Commit>, GitError | CommandError, ChildProcessSpawner.ChildProcessSpawner> {
  // Only this command fails in a repository with no commit yet; any later failure is a real one.
  const head = yield* git(root, ["rev-parse", "--verify", "--quiet", "HEAD"]).pipe(
    Effect.asSome,
    Effect.catchTag("GitError", () => Effect.succeed(Option.none<string>())),
  )
  if (Option.isNone(head)) return Option.none()
  const hash = String.trimEnd(head.value)
  const subject = yield* git(root, ["log", "-1", "--format=%s", hash])
  return Option.some({ hash, subject: String.trimEnd(subject) })
})

export const repositoryState = Effect.fn("git.repositoryState")(function* (
  root: string,
): Effect.fn.Return<RepositoryState, GitError | CommandError, ChildProcessSpawner.ChildProcessSpawner> {
  const head = yield* headCommit(root)
  const status = yield* git(root, ["status", "--porcelain=v1", "--untracked-files=all"])
  return { head, status }
})

/**
 * Compares the repository before and after an agent ran in it. The trees are written with an index and an object
 * folder of their own, so the repository's `.git` stays untouched.
 */
export const makeSnapshots = Effect.fn("git.makeSnapshots")(function* (
  root: string,
): Effect.fn.Return<
  Snapshots,
  GitError | CommandError | PlatformError.PlatformError,
  ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Paths | Scope.Scope
> {
  const fs = yield* FileSystem.FileSystem
  const paths = yield* Paths
  const scratch = yield* fs.makeTempDirectoryScoped({ prefix: "judge-agent-" })
  const objects = yield* git(root, ["rev-parse", "--path-format=absolute", "--git-path", "objects"])
  const env = {
    GIT_INDEX_FILE: paths.join(scratch, "index"),
    GIT_OBJECT_DIRECTORY: paths.join(scratch, "objects"),
    GIT_ALTERNATE_OBJECT_DIRECTORIES: String.trimEnd(objects),
  }

  const take = Effect.gen(function* () {
    const state = yield* repositoryState(root)
    const staged = yield* git(root, ["ls-files", "--stage"])
    // Starting from HEAD keeps tracked files that .gitignore matches, which `add --all` alone would leave out.
    if (Option.isSome(state.head)) yield* git(root, ["read-tree", state.head.value.hash], env)
    yield* git(root, ["add", "--all"], env)
    const tree = yield* git(root, ["write-tree"], env)
    return { ...state, tree: String.trim(tree), staged } satisfies Snapshot
  })

  const changedFiles = (before: Snapshot, after: Snapshot) =>
    git(root, ["diff", "--name-status", "--no-renames", before.tree, after.tree], env).pipe(
      Effect.map((output) => Array.filter(String.split(output, "\n"), String.isNonEmpty)),
    )

  yield* fs.makeDirectory(env.GIT_OBJECT_DIRECTORY)
  return { take, changedFiles }
})
