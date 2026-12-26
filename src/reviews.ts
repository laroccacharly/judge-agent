import { Array, DateTime, Effect, Option, Record, Schema } from "effect"
import { SqlClient, type SqlError, type Statement } from "effect/sql"
import { QueryError } from "./errors.ts"
import type { RepositoryState } from "./git.ts"
import { hasChanges } from "./prompt.ts"
import type { ShownThread } from "./t3.ts"
import { isBlocked, type ParsedReply, Severity, Stars, type Verdict } from "./verdict.ts"

export interface NewReview extends ParsedReply {
  readonly root: string
  readonly state: RepositoryState
  readonly sourceThreadId: Option.Option<string>
  readonly reviewThreadId: string
  readonly thread: Option.Option<ShownThread>
  readonly prompt: string
}

// The rows keep the names of their columns, so --json output matches what `judge-agent sql` sees.
export const ReviewSummary = Schema.Struct({
  id: Schema.Int,
  created_at: Schema.String,
  repository: Schema.String,
  commit_hash: Schema.OptionFromNullOr(Schema.String),
  uncommitted: Schema.BooleanFromBit,
  source_thread_id: Schema.OptionFromNullOr(Schema.String),
  review_thread_id: Schema.String,
  provider: Schema.OptionFromNullOr(Schema.String),
  model: Schema.OptionFromNullOr(Schema.String),
  overall: Schema.OptionFromNullOr(Stars),
  blocked: Schema.OptionFromNullOr(Schema.BooleanFromBit),
})
export type ReviewSummary = typeof ReviewSummary.Type

const ReviewRow = Schema.Struct({ ...ReviewSummary.fields, prompt: Schema.String, body: Schema.String })

const RatingRow = Schema.Struct({ name: Schema.String, stars: Stars })

export const IssueRow = Schema.Struct({
  id: Schema.Int,
  review_id: Schema.Int,
  severity: Severity,
  description: Schema.String,
  blocking: Schema.BooleanFromBit,
  required_change: Schema.OptionFromNullOr(Schema.String),
})
export type IssueRow = typeof IssueRow.Type

export const RatingAverage = Schema.Struct({ name: Schema.String, average: Schema.Finite, reviews: Schema.Int })
export type RatingAverage = typeof RatingAverage.Type

export const SavedReview = Schema.Struct({
  ...ReviewRow.fields,
  ratings: Schema.Array(RatingRow),
  issues: Schema.Array(IssueRow),
})
export type SavedReview = typeof SavedReview.Type

const decodeReviewSummaries = Schema.decodeUnknownEffect(Schema.Array(ReviewSummary))
const decodeReviewRows = Schema.decodeUnknownEffect(Schema.Array(ReviewRow))
const decodeRatingRows = Schema.decodeUnknownEffect(Schema.Array(RatingRow))
const decodeIssueRows = Schema.decodeUnknownEffect(Schema.Array(IssueRow))
const decodeRatingAverages = Schema.decodeUnknownEffect(Schema.Array(RatingAverage))

type ReadError = SqlError.SqlError | Schema.SchemaError

const insertedId = Schema.decodeUnknownEffect(Schema.Tuple([Schema.Struct({ id: Schema.Int })]))

const reviewValues = (review: NewReview, createdAt: string) => ({
  created_at: createdAt,
  repository: review.root,
  commit_hash: review.state.head.pipe(
    Option.map(({ hash }) => hash),
    Option.getOrNull,
  ),
  uncommitted: Number(hasChanges(review.state)),
  source_thread_id: Option.getOrNull(review.sourceThreadId),
  review_thread_id: review.reviewThreadId,
  provider: review.thread.pipe(
    Option.map(({ providerInstanceId }) => providerInstanceId),
    Option.getOrNull,
  ),
  model: review.thread.pipe(
    Option.map(({ model }) => model),
    Option.getOrNull,
  ),
  prompt: review.prompt,
  body: review.body,
  overall: review.verdict.pipe(
    Option.map(({ overall }) => overall),
    Option.getOrNull,
  ),
  blocked: review.verdict.pipe(
    Option.map((verdict) => Number(isBlocked(verdict))),
    Option.getOrNull,
  ),
})

const ratingValues = (reviewId: number, verdict: Verdict) =>
  Array.flatMap(Record.toEntries(verdict.ratings), ([name, stars]) =>
    Option.match(stars, { onNone: () => [], onSome: (value) => [{ review_id: reviewId, name, stars: value }] }),
  )

const issueValues = (reviewId: number, verdict: Verdict) =>
  Array.map(verdict.issues, (issue) => ({
    review_id: reviewId,
    severity: issue.severity,
    description: issue.description,
    blocking: Number(issue.blocking),
    required_change: Option.getOrNull(issue.requiredChange),
  }))

/** Saves the review with its ratings and issues, all or nothing, and resolves to its id. */
export const saveReview = Effect.fn("reviews.save")(function* (
  review: NewReview,
): Effect.fn.Return<number, ReadError, SqlClient.SqlClient> {
  const sql = yield* SqlClient.SqlClient
  const createdAt = yield* DateTime.now.pipe(Effect.map(DateTime.formatIso))
  const insert = Effect.gen(function* () {
    const rows = yield* sql`INSERT INTO reviews ${sql.insert(reviewValues(review, createdAt))} RETURNING id`
    const [{ id }] = yield* insertedId(rows)
    if (Option.isNone(review.verdict)) return id
    const ratings = ratingValues(id, review.verdict.value)
    const issues = issueValues(id, review.verdict.value)
    if (Array.isArrayNonEmpty(ratings)) yield* sql`INSERT INTO ratings ${sql.insert(ratings)}`
    if (Array.isArrayNonEmpty(issues)) yield* sql`INSERT INTO issues ${sql.insert(issues)}`
    return id
  })
  return yield* sql.withTransaction(insert)
})

export interface ReviewFilter {
  readonly repository: Option.Option<string>
  readonly blocked: boolean
  readonly limit: number
}

const inRepository = (sql: SqlClient.SqlClient, repository: Option.Option<string>) =>
  Option.match(repository, { onNone: () => sql`1 = 1`, onSome: (root) => sql`reviews.repository = ${root}` })

const when = (sql: SqlClient.SqlClient, enabled: boolean, condition: Statement.Fragment) => {
  if (enabled) return condition
  return sql`1 = 1`
}

/** The newest reviews first, without their prompt and body. */
export const listReviews = Effect.fn("reviews.list")(function* (
  filter: ReviewFilter,
): Effect.fn.Return<ReadonlyArray<ReviewSummary>, ReadError, SqlClient.SqlClient> {
  const sql = yield* SqlClient.SqlClient
  const conditions = [inRepository(sql, filter.repository), when(sql, filter.blocked, sql`blocked = 1`)]
  const rows = yield* sql`SELECT * FROM reviews WHERE ${sql.and(conditions)} ORDER BY id DESC LIMIT ${filter.limit}`
  return yield* decodeReviewSummaries(rows)
})

/** The review with this id, or the newest one. */
export const findReview = Effect.fn("reviews.find")(function* (
  id: Option.Option<number>,
): Effect.fn.Return<Option.Option<SavedReview>, ReadError, SqlClient.SqlClient> {
  const sql = yield* SqlClient.SqlClient
  const wanted = Option.match(id, { onNone: () => sql`1 = 1`, onSome: (value) => sql`id = ${value}` })
  const rows = yield* sql`SELECT * FROM reviews WHERE ${wanted} ORDER BY id DESC LIMIT 1`
  const reviews = yield* decodeReviewRows(rows)
  const review = Array.head(reviews)
  if (Option.isNone(review)) return Option.none()
  const reviewId = review.value.id
  const ratings = yield* sql`SELECT name, stars FROM ratings WHERE review_id = ${reviewId} ORDER BY rowid`
  const issues = yield* sql`SELECT * FROM issues WHERE review_id = ${reviewId} ORDER BY severity DESC, id`
  return Option.some({
    ...review.value,
    ratings: yield* decodeRatingRows(ratings),
    issues: yield* decodeIssueRows(issues),
  })
})

export interface IssueFilter {
  readonly repository: Option.Option<string>
  readonly reviewId: Option.Option<number>
  readonly blocking: boolean
  readonly minSeverity: number
  readonly limit: number
}

/** The issues of the newest reviews first, and the most severe first within a review. */
export const listIssues = Effect.fn("reviews.listIssues")(function* (
  filter: IssueFilter,
): Effect.fn.Return<ReadonlyArray<IssueRow>, ReadError, SqlClient.SqlClient> {
  const sql = yield* SqlClient.SqlClient
  const conditions = [
    inRepository(sql, filter.repository),
    sql`severity >= ${filter.minSeverity}`,
    ...Option.match(filter.reviewId, { onNone: () => [], onSome: (id) => [sql`review_id = ${id}`] }),
    when(sql, filter.blocking, sql`blocking = 1`),
  ]
  const rows = yield* sql`SELECT issues.* FROM issues JOIN reviews ON reviews.id = review_id
      WHERE ${sql.and(conditions)} ORDER BY review_id DESC, severity DESC, issues.id LIMIT ${filter.limit}`
  return yield* decodeIssueRows(rows)
})

/** Each rating's average over the reviews that gave it, overall first. */
export const averageRatings = Effect.fn("reviews.averageRatings")(function* (
  repository: Option.Option<string>,
): Effect.fn.Return<ReadonlyArray<RatingAverage>, ReadError, SqlClient.SqlClient> {
  const sql = yield* SqlClient.SqlClient
  const included = inRepository(sql, repository)
  const rows = yield* sql`SELECT 'overall' AS name, avg(overall) AS average, count(overall) AS reviews
      FROM reviews WHERE ${included} HAVING count(overall) > 0
      UNION ALL
      SELECT * FROM (SELECT name, avg(stars), count(*) FROM ratings JOIN reviews ON reviews.id = review_id
        WHERE ${included} GROUP BY name ORDER BY name)`
  return yield* decodeRatingAverages(rows)
})

// No column holds a blob, so a query on them gives only these.
const Cell = Schema.OptionFromNullOr(Schema.Union([Schema.String, Schema.Finite]))
export type Cell = typeof Cell.Type
export const QueryRows = Schema.Array(Schema.Record(Schema.String, Cell))
export type QueryRows = typeof QueryRows.Type

const sqliteMessage = ({ reason }: SqlError.SqlError) => {
  if (reason.cause instanceof Error) return reason.cause.message
  return reason._tag
}

/** Runs a query of the user's own. */
export const queryReviews = Effect.fn("reviews.query")(function* (
  query: string,
): Effect.fn.Return<QueryRows, QueryError | Schema.SchemaError, SqlClient.SqlClient> {
  const sql = yield* SqlClient.SqlClient
  const rows = yield* sql
    .unsafe(query)
    .pipe(Effect.mapError((error) => new QueryError({ reason: sqliteMessage(error) })))
  return yield* Schema.decodeUnknownEffect(QueryRows)(rows)
})
