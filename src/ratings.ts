export interface Rating {
  readonly name: string
  readonly question: string
}

/** What every review rates, besides the overall rating. To rate something new, add it here. */
export const RATINGS = [
  { name: "simplicity", question: "Is this the least code and the fewest concepts that solve the problem?" },
  { name: "correctness", question: "Does it do what it intends in normal use?" },
  { name: "reliability", question: "Does it handle the failures that are likely in normal use, without guarding against unlikely ones?" },
  { name: "readability", question: "Can a newcomer follow it quickly?" },
  { name: "design", question: "Is the code in the right place, and does it follow the project's patterns?" },
  { name: "tests", question: "Would the tests catch a realistic regression?" },
] as const satisfies ReadonlyArray<Rating>

export type RatingName = (typeof RATINGS)[number]["name"]

export const OVERALL_QUESTION = "Would you merge this as is?"
