import { Array, Effect, Option, Record, Schema, String } from "effect"
import { type ChildProcessSpawner, CommandLine } from "effect/process"
import type { ModelChoice } from "./config.ts"
import { REVIEW_TIMEOUT, T3_TIMEOUT } from "./constants.ts"
import { type CommandError, ReviewFailedError, ReviewNeedsInputError, T3CommandError, T3OutputError } from "./errors.ts"
import { type Ran, run } from "./process.ts"

export interface ReviewRequest {
  readonly root: string
  readonly title: string
  readonly prompt: string
  /** T3 Code picks its default model when there is none. */
  readonly choice: Option.Option<ModelChoice>
}

export interface FinishedReview {
  readonly threadId: string
  readonly text: string
}

export type T3Error = T3CommandError | T3OutputError | CommandError

const FinishedRun = Schema.Struct({
  threadId: Schema.String,
  status: Schema.String,
  reply: Schema.OptionFromNullOr(Schema.String),
  error: Schema.OptionFromNullOr(Schema.String),
})

const ShownThread = Schema.Struct({
  thread: Schema.Struct({
    link: Schema.String,
    providerInstanceId: Schema.String,
    model: Schema.String,
  }),
})

export type ShownThread = (typeof ShownThread.Type)["thread"]

const decodeFinishedRun = Schema.decodeUnknownEffect(Schema.fromJsonString(FinishedRun))
const decodeShownThread = Schema.decodeUnknownEffect(Schema.fromJsonString(ShownThread))

const unexpectedOutput = (command: string) => (cause: Schema.SchemaError) => new T3OutputError({ command, cause })

const commandFailed = (command: string, ran: Ran) =>
  new T3CommandError({ command, detail: String.trim(ran.stderr) || `exit code ${ran.exitCode}` })

/**
 * Makes `root` itself a T3 project; resolves to whether it was missing. Without its own project, a thread would run in
 * the closest parent project, or in the main checkout of a worktree.
 */
export const ensureProject = Effect.fn("t3.ensureProject")(function* (
  root: string,
): Effect.fn.Return<boolean, T3CommandError | CommandError, ChildProcessSpawner.ChildProcessSpawner> {
  const args = ["project", "add", root]
  const ran = yield* run("t3", args, { timeout: T3_TIMEOUT })
  if (ran.exitCode === 0) return true
  if (String.includes("ProjectAlreadyExistsError")(`${ran.stdout}${ran.stderr}`)) return false
  return yield* commandFailed(CommandLine.display(["t3", ...args]), ran)
})

const modelArgs = ({ provider, model, options }: ModelChoice) => [
  "--provider",
  provider,
  "--model",
  model,
  ...Array.flatMap(Record.toEntries(options), ([id, value]) => ["--option", `${id}=${value}`]),
]

/** Runs the prompt in a new thread and waits for the agent's final message. */
export const review = Effect.fn("t3.review")(function* (
  request: ReviewRequest,
): Effect.fn.Return<
  FinishedReview,
  T3Error | ReviewNeedsInputError | ReviewFailedError,
  ChildProcessSpawner.ChildProcessSpawner
> {
  const command = "t3 thread start"
  const ran = yield* run(
    "t3",
    [
      "thread",
      "start",
      request.root,
      "-",
      "--title",
      request.title,
      ...Option.match(request.choice, { onNone: () => [], onSome: modelArgs }),
      "--wait",
      "--json",
    ],
    { timeout: REVIEW_TIMEOUT, input: request.prompt },
  )
  const { threadId, status, reply, error } = yield* decodeFinishedRun(ran.stdout).pipe(
    Effect.mapError((cause) => {
      // A run that failed or waits for an answer exits non-zero too, but prints its result; other failures do not.
      if (ran.exitCode !== 0) return commandFailed(command, ran)
      return unexpectedOutput(command)(cause)
    }),
  )
  if (status === "waiting") return yield* new ReviewNeedsInputError({ threadId })
  if (status !== "completed" || Option.isNone(reply) || String.trim(reply.value) === "") {
    const reason = Option.getOrElse(error, () => "the agent gave no reply")
    return yield* new ReviewFailedError({ threadId, status, reason })
  }
  return { threadId, text: reply.value }
})

export const showThread = Effect.fn("t3.showThread")(function* (
  threadId: string,
): Effect.fn.Return<ShownThread, T3Error, ChildProcessSpawner.ChildProcessSpawner> {
  const command = "t3 thread show"
  const ran = yield* run("t3", ["thread", "show", threadId, "--messages", "1", "--json"], { timeout: T3_TIMEOUT })
  if (ran.exitCode !== 0) return yield* commandFailed(command, ran)
  const { thread } = yield* decodeShownThread(ran.stdout).pipe(Effect.mapError(unexpectedOutput(command)))
  return thread
})

export const settleThread = Effect.fn("t3.settleThread")(function* (
  threadId: string,
): Effect.fn.Return<void, T3CommandError | CommandError, ChildProcessSpawner.ChildProcessSpawner> {
  const command = "t3 thread settle"
  const ran = yield* run("t3", ["thread", "settle", threadId], { timeout: T3_TIMEOUT })
  if (ran.exitCode !== 0) return yield* commandFailed(command, ran)
})
