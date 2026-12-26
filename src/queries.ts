import { Console, Effect, Option, Schema, String } from "effect"
import { Argument, CliError, Command, Flag } from "effect/cli"
import type { ChildProcessSpawner } from "effect/process"
import { DEFAULT_LIMIT } from "./constants.ts"
import { type CommandError, type NotARepositoryError, ReviewNotFoundError } from "./errors.ts"
import { repositoryRoot } from "./git.ts"
import { Paths } from "./paths.ts"
import { renderAverages, renderIssues, renderReview, renderReviews, renderRows } from "./render.ts"
import {
  averageRatings,
  findReview,
  IssueRow,
  listIssues,
  listReviews,
  queryReviews,
  QueryRows,
  RatingAverage,
  ReviewSummary,
  SavedReview,
} from "./reviews.ts"

const json = Flag.Boolean("json").pipe(
  Flag.withDescription("Print JSON, with nothing shortened"),
  Flag.withDefault(false),
)
const repo = Flag.String("repo").pipe(
  Flag.withDescription("Only this repository: any folder in it, such as . (default: all)"),
  Flag.optional,
)
const limit = Flag.Int("limit").pipe(
  Flag.filter(
    (count) => count > 0,
    () => "must be at least 1",
  ),
  Flag.withDescription("The most to print"),
  Flag.withDefault(DEFAULT_LIMIT),
)

const print = <A, I>(schema: Schema.Codec<A, I>, asJson: boolean, render: (value: A) => string) => {
  const toJson = Schema.encodeSync(Schema.fromJsonString(schema))
  return (value: A) => {
    if (asJson) return Console.log(toJson(value))
    return Console.log(render(value))
  }
}

const rootOf = Effect.fn("queries.rootOf")(function* (
  path: Option.Option<string>,
): Effect.fn.Return<
  Option.Option<string>,
  NotARepositoryError | CommandError,
  ChildProcessSpawner.ChildProcessSpawner | Paths
> {
  if (Option.isNone(path)) return Option.none()
  const paths = yield* Paths
  const root = yield* repositoryRoot(paths.resolve(path.value))
  return Option.some(root)
})

export const reviewsCommand = Command.make(
  "reviews",
  {
    repo,
    blocked: Flag.Boolean("blocked").pipe(Flag.withDescription("Only the ones that block"), Flag.withDefault(false)),
    limit,
    json,
  },
  Effect.fn("queries.reviews")(function* (input) {
    const repository = yield* rootOf(input.repo)
    const reviews = yield* listReviews({ repository, blocked: input.blocked, limit: input.limit })
    yield* print(Schema.Array(ReviewSummary), input.json, renderReviews)(reviews)
  }),
).pipe(Command.withDescription("List the saved reviews, newest first."))

export const showCommand = Command.make(
  "show",
  {
    id: Argument.Int("id").pipe(Argument.withDescription("Review id (default: the newest)"), Argument.optional),
    json,
  },
  Effect.fn("queries.show")(function* (input) {
    const review = yield* findReview(input.id)
    if (Option.isNone(review)) return yield* new ReviewNotFoundError({ id: input.id })
    yield* print(SavedReview, input.json, renderReview)(review.value)
  }),
).pipe(Command.withDescription("Show one review with its ratings, issues and text."))

export const issuesCommand = Command.make(
  "issues",
  {
    repo,
    review: Flag.Int("review").pipe(Flag.withDescription("Only this review's issues, by id"), Flag.optional),
    blocking: Flag.Boolean("blocking").pipe(Flag.withDescription("Only the ones that block"), Flag.withDefault(false)),
    minSeverity: Flag.ChoiceWithValue("min-severity", [
      ["low", 1],
      ["medium", 2],
      ["high", 3],
    ]).pipe(Flag.withDescription("Leave out less severe issues"), Flag.withDefault(1)),
    limit,
    json,
  },
  Effect.fn("queries.issues")(function* (input) {
    const repository = yield* rootOf(input.repo)
    const { review: reviewId, blocking, minSeverity } = input
    const issues = yield* listIssues({ repository, reviewId, blocking, minSeverity, limit: input.limit })
    yield* print(Schema.Array(IssueRow), input.json, renderIssues)(issues)
  }),
).pipe(Command.withDescription("List the issues the reviews found, from the newest review on."))

export const ratingsCommand = Command.make(
  "ratings",
  { repo, json },
  Effect.fn("queries.ratings")(function* (input) {
    const repository = yield* rootOf(input.repo)
    const averages = yield* averageRatings(repository)
    yield* print(Schema.Array(RatingAverage), input.json, renderAverages)(averages)
  }),
).pipe(Command.withDescription("Average each rating over the saved reviews."))

// A read-only connection still lets VACUUM INTO write a new file, so only queries get through.
const isQuery = (query: string) => /^\s*(select|with)\b/i.test(query)

export const sqlCommand = Command.make(
  "sql",
  { query: Argument.String("query").pipe(Argument.withDescription("One SELECT statement")), json },
  Effect.fn("queries.sql")(function* (input) {
    const rows = yield* queryReviews(input.query)
    yield* print(QueryRows, input.json, renderRows)(rows)
  }),
).pipe(
  Command.validate(({ query }) => {
    if (isQuery(query)) return Effect.void
    return Effect.fail(new CliError.ValidationError({ message: "The query must start with SELECT or WITH." }))
  }),
  Command.withDescription(
    String.stripMargin(`Run a read-only SQL query on the tables reviews, ratings and issues.
      |See their columns with: judge-agent sql "SELECT sql FROM sqlite_schema" --json`),
  ),
)
