import { Effect, Option, String } from "effect"
import { Argument, CliError, Command, Flag } from "effect/cli"
import { judge } from "./judge.ts"

const config = {
  path: Argument.String("path").pipe(
    Argument.withDescription("A folder in the repository to review (default: the current one)"),
    Argument.withDefault("."),
  ),
  prompt: Flag.String("prompt").pipe(
    Flag.withDescription(
      "Replace the default review prompt. The rule not to edit files and the ratings are always added",
    ),
    Flag.optional,
  ),
  promptFile: Flag.FileText("prompt-file").pipe(
    Flag.withDescription("Replace the default review prompt with this file's text"),
    Flag.optional,
  ),
  sourceThread: Flag.String("source-thread").pipe(
    Flag.withDescription("Id of the T3 Code thread that wrote the code, saved with the review"),
    Flag.optional,
  ),
  provider: Flag.String("provider").pipe(
    Flag.withDescription(
      "T3 Code provider instance, with --model (default: the one in ~/.judge-agent/config.json, else T3 Code's)",
    ),
    Flag.optional,
  ),
  model: Flag.String("model").pipe(Flag.withDescription("Model slug, with --provider"), Flag.optional),
  options: Flag.KeyValuePair("option").pipe(
    Flag.withDescription("Model option as id=value, such as thinking=high. Repeatable; the ids depend on the model"),
    Flag.withDefault({}),
  ),
}

type Input = Command.Command.Config.Infer<typeof config>

const usageProblem = (input: Input): Option.Option<string> => {
  if (Option.isSome(input.prompt) && Option.isSome(input.promptFile)) {
    return Option.some("Use --prompt or --prompt-file, not both.")
  }
  if (Option.isSome(input.provider) !== Option.isSome(input.model)) {
    return Option.some("--provider and --model go together.")
  }
  const prompt = Option.orElse(input.prompt, () => input.promptFile)
  if (Option.isSome(prompt) && String.trim(prompt.value) === "") return Option.some("The prompt is empty.")
  return Option.none()
}

export const judgeCommand = Command.make("judge-agent", config, (input) =>
  judge({
    path: input.path,
    prompt: Option.orElse(input.prompt, () => input.promptFile),
    sourceThreadId: input.sourceThread,
    model: Option.all({ provider: input.provider, model: input.model }),
    options: input.options,
  }),
).pipe(
  Command.validate((input) =>
    Option.match(usageProblem(input), {
      onNone: () => Effect.void,
      onSome: (message) => Effect.fail(new CliError.ValidationError({ message })),
    }),
  ),
  Command.withDescription(
    "Have an agent review a repository in a T3 Code thread: its uncommitted changes, or its last commit when there are none. The review is printed, and saved with its ratings and issues in ~/.judge-agent/judge.db, which the subcommands read.",
  ),
)
