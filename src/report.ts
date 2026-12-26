import { DateTime, Effect, FileSystem, Option, type PlatformError, Schema, String } from "effect"
import type { RepositoryState } from "./git.ts"
import { Paths } from "./paths.ts"
import { hasChanges } from "./prompt.ts"
import type { ShownThread } from "./t3.ts"

export interface Report {
  readonly root: string
  readonly state: RepositoryState
  readonly thread: ShownThread
  readonly prompt: string
  readonly review: string
}

const quoted = Schema.encodeSync(Schema.fromJsonString(Schema.String))

const commitLine = (state: RepositoryState) =>
  Option.match(state.head, { onNone: () => "none", onSome: ({ hash, subject }) => `${hash} ${subject}` })

const renderReport = (report: Report, createdAt: string) => `---
repository: ${quoted(report.root)}
commit: ${quoted(commitLine(report.state))}
uncommittedChanges: ${hasChanges(report.state)}
thread: ${quoted(report.thread.link)}
provider: ${quoted(report.thread.providerInstanceId)}
model: ${quoted(report.thread.model)}
createdAt: ${quoted(createdAt)}
prompt: ${quoted(report.prompt)}
---

${String.trim(report.review)}
`

/** Saves the review under the data folder and resolves to its path. */
export const saveReport = Effect.fn("report.save")(function* (
  report: Report,
): Effect.fn.Return<string, PlatformError.PlatformError, FileSystem.FileSystem | Paths> {
  const fs = yield* FileSystem.FileSystem
  const paths = yield* Paths
  const createdAt = yield* DateTime.now.pipe(Effect.map(DateTime.formatIso))
  const folder = paths.join(paths.dataDir, paths.basename(report.root))
  const file = paths.join(folder, `${String.replaceAll(":", "-")(createdAt)}.md`)
  yield* fs.makeDirectory(folder, { recursive: true })
  yield* fs.writeFileString(file, renderReport(report, createdAt), { flag: "wx" })
  return file
})
