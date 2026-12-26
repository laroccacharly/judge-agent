import { Array, Console, Effect, type FileSystem, Option, type PlatformError, Record, type Scope, String } from "effect"
import { CliError } from "effect/cli"
import type { ChildProcessSpawner } from "effect/process"
import { configuredModel, type ModelChoice } from "./config.ts"
import {
  type CommandError,
  type ConfigFileError,
  type GitError,
  NoModelForOptionsError,
  type NotARepositoryError,
  NothingToReviewError,
  type ReviewFailedError,
  type ReviewNeedsInputError,
} from "./errors.ts"
import { makeSnapshots, type RepositoryState, repositoryRoot, type Snapshot, type Snapshots } from "./git.ts"
import { Paths } from "./paths.ts"
import { defaultPrompt, hasChanges, withReadOnlyRule } from "./prompt.ts"
import { saveReport } from "./report.ts"
import { ensureProject, review, showThread, type T3Error } from "./t3.ts"

export interface JudgeRequest {
  readonly path: string
  /** Replaces the default prompt. */
  readonly prompt: Option.Option<string>
  /** The model asked for on the command line; config.json has the default. */
  readonly model: Option.Option<Pick<ModelChoice, "provider" | "model">>
  /** Added to the options in config.json, or the only ones when `model` replaces its model. */
  readonly options: ModelChoice["options"]
}

type JudgeServices = ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Paths
type ReviewError = T3Error | ReviewNeedsInputError | ReviewFailedError | PlatformError.PlatformError

const subjectOf = (state: RepositoryState) => {
  if (hasChanges(state)) return "uncommitted changes"
  return Option.match(state.head, { onNone: () => "empty repository", onSome: ({ hash }) => String.slice(0, 7)(hash) })
}

const headHash = (state: RepositoryState) =>
  Option.match(state.head, { onNone: () => "none", onSome: ({ hash }) => hash })

const changeWarnings = (before: Snapshot, after: Snapshot, files: ReadonlyArray<string>) => {
  const headMoved = headHash(before) !== headHash(after)
  if (headMoved) return [`HEAD moved from ${headHash(before)} to ${headHash(after)}`, ...files]
  if (before.staged !== after.staged) return ["the staged changes are different", ...files]
  return files
}

const warnAboutChanges = (warnings: ReadonlyArray<string>) => {
  if (warnings.length === 0) return Effect.void
  const lines = Array.map(warnings, (warning) => `  ${warning}`)
  return Console.error(Array.join(["WARNING: the repository changed during the review:", ...lines], "\n"))
}

const chooseModel = Effect.fn("judge.chooseModel")(function* (
  request: JudgeRequest,
): Effect.fn.Return<
  Option.Option<ModelChoice>,
  ConfigFileError | NoModelForOptionsError | PlatformError.PlatformError,
  FileSystem.FileSystem | Paths
> {
  if (Option.isSome(request.model)) return Option.some({ ...request.model.value, options: request.options })
  const configured = yield* configuredModel()
  if (Option.isNone(configured) && !Record.isEmptyReadonlyRecord(request.options)) {
    const { configPath } = yield* Paths
    return yield* new NoModelForOptionsError({ path: configPath })
  }
  return Option.map(configured, (choice) => ({ ...choice, options: { ...choice.options, ...request.options } }))
})

const checkForChanges = Effect.fn("judge.checkForChanges")(function* (
  snapshots: Snapshots,
  before: Snapshot,
): Effect.fn.Return<void, GitError | CommandError, ChildProcessSpawner.ChildProcessSpawner> {
  const after = yield* snapshots.take
  const files = yield* snapshots.changedFiles(before, after)
  yield* warnAboutChanges(changeWarnings(before, after, files))
})

const reviewAndSave = Effect.fn("judge.reviewAndSave")(function* (
  root: string,
  state: RepositoryState,
  prompt: string,
  choice: Option.Option<ModelChoice>,
): Effect.fn.Return<string, ReviewError, JudgeServices> {
  const paths = yield* Paths
  const title = `Judge ${paths.basename(root)}: ${subjectOf(state)}`
  const { threadId, text } = yield* review({ root, title, prompt, choice })
  const thread = yield* showThread(threadId).pipe(
    Effect.catch((error) =>
      // The review is done and paid for, so it is saved even without the details of its thread.
      Console.error(`WARNING: could not look up the thread: ${error[CliError.userMessage]}`).pipe(
        Effect.as({ link: threadId, providerInstanceId: "unknown", model: "unknown" }),
      ),
    ),
  )
  return yield* saveReport({ root, state, thread, prompt, review: text })
})

/** Has an agent review the repository, warns if its files changed meanwhile, and prints the saved review's path. */
export const judge = Effect.fn("judge")(function* (
  request: JudgeRequest,
): Effect.fn.Return<
  void,
  ReviewError | GitError | NotARepositoryError | NothingToReviewError | ConfigFileError | NoModelForOptionsError,
  JudgeServices | Scope.Scope
> {
  const paths = yield* Paths
  const root = yield* repositoryRoot(paths.resolve(request.path))
  const choice = yield* chooseModel(request)
  const snapshots = yield* makeSnapshots(root)
  const before = yield* snapshots.take
  const prompt = Option.orElse(request.prompt, () => defaultPrompt(before))
  if (Option.isNone(prompt)) return yield* new NothingToReviewError({ root })

  if (yield* ensureProject(root)) yield* Console.error(`Added ${root} to T3 Code.`)
  yield* Console.error(`Reviewing ${root} (${subjectOf(before)}) in T3 Code...`)

  // The agent may have edited files even when its review failed, so the check runs either way.
  const saved = yield* reviewAndSave(root, before, withReadOnlyRule(prompt.value), choice).pipe(Effect.exit)
  yield* checkForChanges(snapshots, before).pipe(
    Effect.catch((error) =>
      Console.error(`WARNING: could not check whether the repository changed: ${error[CliError.userMessage]}`),
    ),
  )
  const file = yield* saved
  yield* Console.log(file)
}, Effect.scoped)
