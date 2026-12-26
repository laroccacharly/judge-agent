import { Schema } from "effect"
import { CliError } from "effect/cli"

export class CommandTimeoutError extends Schema.TaggedError<CommandTimeoutError, { readonly brand: unique symbol }>()(
  "CommandTimeoutError",
  { command: Schema.String, timeout: Schema.String },
) {
  override get [CliError.userMessage]() {
    return `${this.command} did not finish within ${this.timeout}.`
  }
}

export class CommandNotStartedError extends Schema.TaggedError<
  CommandNotStartedError,
  { readonly brand: unique symbol }
>()(
  "CommandNotStartedError",
  { command: Schema.String, reason: Schema.String },
) {
  override get [CliError.userMessage]() {
    return `Could not run ${this.command}: ${this.reason}`
  }
}

export class ConfigFileError extends Schema.TaggedError<ConfigFileError, { readonly brand: unique symbol }>()(
  "ConfigFileError",
  { path: Schema.String, reason: Schema.String },
) {
  override get [CliError.userMessage]() {
    return `${this.path} is not valid: ${this.reason}`
  }
}

export class NotARepositoryError extends Schema.TaggedError<NotARepositoryError, { readonly brand: unique symbol }>()(
  "NotARepositoryError",
  { path: Schema.String },
) {
  override get [CliError.userMessage]() {
    return `${this.path} is not a folder inside a git repository.`
  }
}

export class GitError extends Schema.TaggedError<GitError, { readonly brand: unique symbol }>()(
  "GitError",
  { command: Schema.String, detail: Schema.String },
) {
  override get [CliError.userMessage]() {
    return `${this.command} failed: ${this.detail}`
  }
}

export class NothingToReviewError extends Schema.TaggedError<NothingToReviewError, { readonly brand: unique symbol }>()(
  "NothingToReviewError",
  { root: Schema.String },
) {
  override get [CliError.userMessage]() {
    return `${this.root} has no commit and no changes to review.`
  }
}

export class NoModelForOptionsError extends Schema.TaggedError<
  NoModelForOptionsError,
  { readonly brand: unique symbol }
>()("NoModelForOptionsError", { path: Schema.String }) {
  override get [CliError.userMessage]() {
    return `--option needs a model: set one in ${this.path}, or pass --provider and --model.`
  }
}

export class T3CommandError extends Schema.TaggedError<T3CommandError, { readonly brand: unique symbol }>()(
  "T3CommandError",
  { command: Schema.String, detail: Schema.String },
) {
  override get [CliError.userMessage]() {
    return `${this.command} failed: ${this.detail}`
  }
}

export class T3OutputError extends Schema.TaggedError<T3OutputError, { readonly brand: unique symbol }>()(
  "T3OutputError",
  { command: Schema.String, cause: Schema.Defect() },
) {
  override get [CliError.userMessage]() {
    return `${this.command} printed something unexpected. Its output may have changed in a newer T3 Code.`
  }
}

export class ReviewNeedsInputError extends Schema.TaggedError<
  ReviewNeedsInputError,
  { readonly brand: unique symbol }
>()(
  "ReviewNeedsInputError",
  { threadId: Schema.String },
) {
  override get [CliError.userMessage]() {
    return `The judge is waiting for an answer in thread ${this.threadId}. Open it in T3 Code; its review is not saved.`
  }
}

export class ReviewFailedError extends Schema.TaggedError<ReviewFailedError, { readonly brand: unique symbol }>()(
  "ReviewFailedError",
  { threadId: Schema.String, status: Schema.String, reason: Schema.String },
) {
  override get [CliError.userMessage]() {
    return `The review in thread ${this.threadId} ended as ${this.status}: ${this.reason}`
  }
}

export type CommandError = CommandNotStartedError | CommandTimeoutError
