import { Array, Option, Schema, String } from "effect"
import { RATINGS, type RatingName } from "./ratings.ts"

export const Stars = Schema.Literals([1, 2, 3, 4, 5])
export const Severity = Schema.Literals([1, 2, 3])

const Issue = Schema.Struct({
  severity: Severity,
  description: Schema.NonEmptyString,
  edgeCase: Schema.Boolean,
  blocking: Schema.Boolean,
  requiredChange: Schema.OptionFromOptionalNullOr(Schema.NonEmptyString),
}).check(
  Schema.makeFilter((issue) => !issue.blocking || Option.isSome(issue.requiredChange), {
    expected: "a requiredChange for a blocking issue",
  }),
)

/** The JSON block at the end of a review. Every rating is there, null when it does not apply to the change. */
const Verdict = Schema.Struct({
  overall: Stars,
  ratings: Schema.Record(
    Schema.Literals(Array.map(RATINGS, ({ name }): RatingName => name)),
    Schema.OptionFromNullOr(Stars),
  ),
  issues: Schema.Array(Issue),
})
export type Verdict = typeof Verdict.Type

export interface ParsedReply {
  readonly body: string
  /** None when the reply does not end with a valid JSON block; the body is then the whole reply. */
  readonly verdict: Option.Option<Verdict>
}

const decodeVerdict = Schema.decodeUnknownOption(Schema.fromJsonString(Verdict))

// Only the block that ends the reply counts: one before other text may be an example.
const FINAL_JSON_BLOCK = /^```json[ \t]*\r?\n((?:(?!^```)[\s\S])*)^```\s*(?![\s\S])/m

/** Splits a reply into the freeform review and the verdict in the JSON block at its end. */
export const parseReply = (reply: string): ParsedReply => {
  const unparsed = { body: String.trim(reply), verdict: Option.none() }
  const block = String.match(FINAL_JSON_BLOCK)(reply)
  if (Option.isNone(block)) return unparsed
  const [text, json] = block.value
  const verdict = decodeVerdict(json)
  if (Option.isNone(verdict)) return unparsed
  return { body: String.trim(String.slice(0, -text.length)(reply)), verdict }
}

export const isBlocked = (verdict: Verdict) => Array.some(verdict.issues, ({ blocking }) => blocking)
