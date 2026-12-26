import { Array, Number, Option, Record, String } from "effect"
import { MAX_CELL_WIDTH, MAX_STARS, SHORT_HASH_LENGTH } from "./constants.ts"
import type { Cell, IssueRow, QueryRows, RatingAverage, ReviewSummary, SavedReview } from "./reviews.ts"

const SEVERITY_NAMES = { 1: "low", 2: "medium", 3: "high" } as const

const lines = (parts: ReadonlyArray<string>) => Array.join(parts, "\n")

const stars = (count: number) => String.repeat(count)("★") + String.repeat(MAX_STARS - count)("☆")

const overallOf = ({ overall }: ReviewSummary) => Option.match(overall, { onNone: () => "-", onSome: stars })

const verdictOf = ({ blocked }: ReviewSummary) => {
  if (Option.isNone(blocked)) return "unknown"
  if (blocked.value) return "BLOCKED"
  return "ok"
}

const reviewedOf = (review: ReviewSummary) => {
  const commit = Option.match(review.commit_hash, {
    onNone: () => "no commit",
    onSome: String.slice(0, SHORT_HASH_LENGTH),
  })
  if (review.uncommitted) return `${commit} + changes`
  return commit
}

const modelOf = ({ provider, model }: ReviewSummary) =>
  Option.match(Option.all([provider, model]), { onNone: () => "-", onSome: Array.join("/") })

const table = (header: ReadonlyArray<string>, rows: ReadonlyArray<ReadonlyArray<string>>) => {
  const all = [header, ...rows]
  const widths = Array.map(header, (_, column) =>
    Array.reduce(all, 0, (widest, row) => Number.max(widest, row[column]?.length ?? 0)),
  )
  const renderRow = (row: ReadonlyArray<string>) =>
    String.trimEnd(
      Array.join(
        Array.map(row, (cell, column) => String.padEnd(widths[column] ?? 0)(cell)),
        "  ",
      ),
    )
  return lines(Array.map(all, renderRow))
}

export const renderReviews = (reviews: ReadonlyArray<ReviewSummary>) => {
  if (reviews.length === 0) return "No reviews."
  return table(
    ["ID", "CREATED (UTC)", "REPOSITORY", "REVIEWED", "OVERALL", "VERDICT", "MODEL"],
    Array.map(reviews, (review) => [
      `${review.id}`,
      String.replace("T", " ")(String.slice(0, "YYYY-MM-DDTHH:MM".length)(review.created_at)),
      review.repository,
      reviewedOf(review),
      overallOf(review),
      verdictOf(review),
      modelOf(review),
    ]),
  )
}

const severityOf = ({ severity, blocking }: IssueRow) => {
  if (blocking) return `${SEVERITY_NAMES[severity]}, BLOCKING`
  return SEVERITY_NAMES[severity]
}

const renderIssue = (issue: IssueRow) => {
  const change = issue.required_change.pipe(
    Option.map((text) => `  Required change: ${text}`),
    Option.toArray,
  )
  return lines([`- [${severityOf(issue)}] ${issue.description}`, ...change])
}

const issuesSection = (issues: ReadonlyArray<IssueRow>) => {
  if (issues.length === 0) return "No issues."
  return lines(["Issues", ...Array.map(issues, renderIssue)])
}

export const renderIssues = (issues: ReadonlyArray<IssueRow>) => {
  if (!Array.isReadonlyArrayNonEmpty(issues)) return "No issues."
  const byReview = Array.groupWith(issues, (a, b) => a.review_id === b.review_id)
  return Array.join(
    Array.map(byReview, (group) => lines([`Review ${group[0].review_id}`, ...Array.map(group, renderIssue)])),
    "\n\n",
  )
}

export const renderAverages = (averages: ReadonlyArray<RatingAverage>) => {
  if (averages.length === 0) return "No ratings."
  return table(
    ["RATING", "AVERAGE", "REVIEWS"],
    Array.map(averages, ({ name, average, reviews }) => [name, average.toFixed(1), `${reviews}`]),
  )
}

/** One review in full: what it is about, its ratings and issues, then its text. */
export const renderReview = (review: SavedReview) => {
  const sourceThread = review.source_thread_id.pipe(
    Option.map((id) => ["source thread", id]),
    Option.toArray,
  )
  const issues = review.blocked.pipe(
    Option.map(() => issuesSection(review.issues)),
    Option.toArray,
  )
  const about = table(
    [`Review ${review.id}`, verdictOf(review)],
    [
      ["repository", review.repository],
      ["reviewed", reviewedOf(review)],
      ["created", review.created_at],
      ["model", modelOf(review)],
      ["thread", review.review_thread_id],
      ...sourceThread,
      ["overall", overallOf(review)],
      ...Array.map(review.ratings, (rating) => [rating.name, stars(rating.stars)]),
    ],
  )
  return Array.join([about, ...issues, review.body], "\n\n")
}

const cellOf = (cell: Cell) => {
  if (Option.isNone(cell)) return "-"
  const text = String.replaceAll(/\s+/g, " ")(`${cell.value}`)
  if (text.length <= MAX_CELL_WIDTH) return text
  return `${String.slice(0, MAX_CELL_WIDTH - 1)(text)}…`
}

export const renderRows = (rows: QueryRows) => {
  if (!Array.isReadonlyArrayNonEmpty(rows)) return "No rows."
  const columns = Record.keys(rows[0])
  return table(
    columns,
    Array.map(rows, (row) => Array.map(columns, (column) => cellOf(row[column] ?? Option.none()))),
  )
}
