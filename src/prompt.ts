import { Array, Option, String } from "effect"
import type { Commit, RepositoryState } from "./git.ts"
import { OVERALL_QUESTION, RATINGS } from "./ratings.ts"

const HOW_TO_REVIEW = `Read whatever surrounding code you need to judge it. Say what matters most, in whatever form fits.`

const READ_ONLY = "This is a review only: do not edit, create or delete files, and do not commit, stage or stash."

const uncommittedPrompt = `Review the current uncommitted changes in this repository: staged, unstaged and untracked files.
${HOW_TO_REVIEW}`

const commitPrompt = (commit: Commit) => `Review only the last commit in this repository, ${commit.hash}.
${HOW_TO_REVIEW}`

export const hasChanges = (state: RepositoryState) => state.status !== ""

const ratingLines = Array.join(
  Array.map(RATINGS, ({ name, question }) => `- ${name}: ${question}`),
  "\n",
)

const ratingsExample = Array.join(
  Array.map(RATINGS, ({ name }) => `"${name}": 4`),
  ", ",
)

const HOW_TO_ANSWER = `Write the complete review as freeform Markdown in your final message: only that message is kept.

Rate only the change under review, from 1 to 5 stars, where 5 is best:
${ratingLines}
- overall: ${OVERALL_QUESTION}

Decide whether anything should block the change. Mark an issue as blocking only when the change should not go in before it is fixed, and say exactly what must change. Severity is 1 (low), 2 (medium) or 3 (high).

Keeping the code simple matters more than handling every case: edge cases get fixed once they actually occur. Mark an issue as an edge case when it needs unusual conditions or timing and nothing shows it has happened. An edge case does not block, whatever its severity, unless it would permanently lose data or open a security hole. Do not lower a rating because an edge case is unhandled, and lower simplicity when the change adds code for cases that are unlikely to occur. When you ask for a change, ask for the simplest one that works.

End the message with one JSON block in this form. Use null for a rating that does not apply, and an empty list when there are no issues:

\`\`\`json
{
  "overall": 4,
  "ratings": { ${ratingsExample} },
  "issues": [
    { "severity": 3, "description": "What is wrong, and where", "edgeCase": false, "blocking": true, "requiredChange": "What must change" },
    { "severity": 1, "description": "What is wrong, and where", "edgeCase": true, "blocking": false, "requiredChange": null }
  ]
}
\`\`\``

/** The uncommitted changes when there are any, else the last commit; none in a repository with neither. */
export const defaultPrompt = (state: RepositoryState): Option.Option<string> => {
  if (hasChanges(state)) return Option.some(uncommittedPrompt)
  return Option.map(state.head, commitPrompt)
}

/** Adds what every review needs, whatever its prompt: the rule not to edit, and the ratings and issues to answer with. */
export const withReviewRules = (prompt: string) => `${String.trim(prompt)}\n\n${READ_ONLY}\n\n${HOW_TO_ANSWER}`
