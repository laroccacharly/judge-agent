import { Option, String } from "effect"
import type { Commit, RepositoryState } from "./git.ts"

const HOW_TO_REVIEW = `Read whatever surrounding code you need to judge it. Say what matters most, in whatever form fits.
Write the complete review as Markdown in your final message: only that message is kept.`

const READ_ONLY = "This is a review only: do not edit, create or delete files, and do not commit, stage or stash."

const uncommittedPrompt = `Review the current uncommitted changes in this repository: staged, unstaged and untracked files.
${HOW_TO_REVIEW}`

const commitPrompt = (commit: Commit) => `Review only the last commit in this repository, ${commit.hash}.
${HOW_TO_REVIEW}`

export const hasChanges = (state: RepositoryState) => state.status !== ""

/** The uncommitted changes when there are any, else the last commit; none in a repository with neither. */
export const defaultPrompt = (state: RepositoryState): Option.Option<string> => {
  if (hasChanges(state)) return Option.some(uncommittedPrompt)
  return Option.map(state.head, commitPrompt)
}

export const withReadOnlyRule = (prompt: string) => `${String.trim(prompt)}\n\n${READ_ONLY}`
