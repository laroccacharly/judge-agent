import { Duration, Effect, Option, Stream } from "effect"
import { ChildProcess, ChildProcessSpawner, CommandLine } from "effect/process"
import { KILL_AFTER } from "./constants.ts"
import { type CommandError, CommandNotStartedError, CommandTimeoutError } from "./errors.ts"

export interface RunOptions {
  readonly timeout: Duration.Duration
  readonly input?: string
  readonly env?: Readonly<Record<string, string>>
}

export interface Ran {
  readonly stdout: string
  readonly stderr: string
  readonly exitCode: number
}

const stdinOf = (options: RunOptions) =>
  Option.match(Option.fromUndefinedOr(options.input), {
    onNone: () => "ignore" as const,
    onSome: (input) => Stream.make(input).pipe(Stream.encodeText),
  })

/** Runs a command to its end. A non-zero exit code is a result, for the caller to judge. */
export const run = Effect.fn("process.run")(function* (
  bin: string,
  args: ReadonlyArray<string>,
  options: RunOptions,
): Effect.fn.Return<Ran, CommandError, ChildProcessSpawner.ChildProcessSpawner> {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const command = CommandLine.display([bin, ...args])
  const collect = Effect.gen(function* () {
    const handle = yield* spawner.spawn(
      ChildProcess.make(bin, [...args], {
        stdin: stdinOf(options),
        env: { ...options.env },
        extendEnv: true,
        forceKillAfter: KILL_AFTER,
      }),
    )
    const [stdout, stderr, exitCode] = yield* Effect.all(
      [
        handle.stdout.pipe(Stream.decodeText, Stream.mkString),
        handle.stderr.pipe(Stream.decodeText, Stream.mkString),
        handle.exitCode,
      ],
      { concurrency: "unbounded" },
    )
    return { stdout, stderr, exitCode: Number(exitCode) }
  })
  return yield* collect.pipe(
    Effect.scoped,
    Effect.mapError((error) => new CommandNotStartedError({ command, reason: error.message })),
    Effect.timeoutOrElse({
      duration: options.timeout,
      orElse: () => Effect.fail(new CommandTimeoutError({ command, timeout: Duration.format(options.timeout) })),
    }),
  )
})
