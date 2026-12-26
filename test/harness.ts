import { BunServices } from "@effect/platform-bun"
import { Effect, FileSystem, Layer, Path, type PlatformError, Schema, type Scope, String } from "effect"
import type { ChildProcessSpawner } from "effect/process"
import { GIT_TIMEOUT, T3_TIMEOUT } from "../src/constants.ts"
import type { CommandError } from "../src/errors.ts"
import { Paths } from "../src/paths.ts"
import { run } from "../src/process.ts"

const TestServices = Paths.layer.pipe(Layer.provideMerge(BunServices.layer))
type TestServices = Layer.Success<typeof TestServices>

export const runTest = <A, E>(body: Effect.Effect<A, E, TestServices | Scope.Scope>): Promise<A> =>
  body.pipe(Effect.scoped, Effect.provide(TestServices), Effect.runPromise)

export type T3Mode =
  | "new-project"
  | "known-project"
  | "failed"
  | "waiting"
  | "partial"
  | "offline"
  | "usage"
  | "edits"
  | "edits-and-fails"
  | "breaks-git"
  | "stages"
  | "restages"
  | "no-details"
  | "no-settle"
  | "blocks"
  | "no-verdict"
  | "no-change-named"
  | "six-stars"
  | "text-after-verdict"
  | "crlf"

const Rows = Schema.Array(Schema.Record(Schema.String, Schema.Json))
type Rows = typeof Rows.Type
const decodeRows = Schema.decodeUnknownEffect(Schema.fromJsonString(Rows))

const identity = ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false"]

/** A git repository, a fake `t3` first on the PATH, and a home for the reviews, all in a temporary folder. */
export const makeSandbox = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const dir = yield* fs.makeTempDirectoryScoped({ prefix: "judge-agent-test-" }).pipe(Effect.flatMap(fs.realPath))
  const repo = path.join(dir, "repo")
  const bin = path.join(dir, "bin")
  const home = path.join(dir, "home")
  yield* fs.makeDirectory(repo)
  yield* fs.makeDirectory(bin)
  yield* fs.symlink(path.join(import.meta.dir, "fake-t3"), path.join(bin, "t3"))

  const git = (...args: ReadonlyArray<string>) =>
    run("git", ["-C", repo, ...identity, ...args], { timeout: GIT_TIMEOUT }).pipe(
      Effect.map((ran) => String.trim(ran.stdout)),
    )
  const write = (file: string, text: string) => fs.writeFileString(path.join(repo, file), text)
  const commit = Effect.fn("sandbox.commit")(function* (
    text: string,
  ): Effect.fn.Return<string, PlatformError.PlatformError | CommandError, ChildProcessSpawner.ChildProcessSpawner> {
    yield* write("file.txt", text)
    yield* git("add", "--all")
    yield* git("commit", "--quiet", "--message", "a commit")
    return yield* git("rev-parse", "HEAD")
  })
  const judge = (mode: T3Mode, ...args: ReadonlyArray<string>) =>
    run(process.execPath, [path.join(import.meta.dir, "../src/cli.ts"), ...args], {
      timeout: T3_TIMEOUT,
      env: {
        PATH: `${bin}:${Bun.env.PATH ?? ""}`,
        JUDGE_AGENT_HOME: home,
        FAKE_T3_DIR: dir,
        FAKE_T3_MODE: mode,
      },
    })
  const configure = (text: string) =>
    fs.makeDirectory(home).pipe(Effect.andThen(fs.writeFileString(path.join(home, "config.json"), text)))
  const sent = (file: "calls" | "prompt") => fs.readFileString(path.join(dir, file))
  /** The rows a query gives through the command line; none before the first review. */
  const query = Effect.fn("sandbox.query")(function* (
    sql: string,
  ): Effect.fn.Return<Rows, CommandError | Schema.SchemaError, ChildProcessSpawner.ChildProcessSpawner> {
    const ran = yield* judge("offline", "sql", sql, "--json")
    return yield* decodeRows(ran.stdout)
  })

  yield* git("init", "--quiet")
  return { dir, repo, home, git, write, commit, judge, configure, sent, query }
})
