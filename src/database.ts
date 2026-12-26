import { SqliteClient, SqliteMigrator } from "@effect/sql-sqlite-bun"
import { Effect, FileSystem, Layer } from "effect"
import { Reactivity } from "effect/reactivity"
import { SqlClient } from "effect/sql"
import { NoReviewsYetError } from "./errors.ts"
import init from "./migrations/0001_init.ts"
import edgeCase from "./migrations/0002_edge_case.ts"
import { Paths } from "./paths.ts"

const migrations = SqliteMigrator.layer({
  loader: SqliteMigrator.fromRecord({ "0001_init": init, "0002_edge_case": edgeCase }),
})

const writableClient = Layer.effect(
  SqlClient.SqlClient,
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const { home, databasePath } = yield* Paths
    yield* fs.makeDirectory(home, { recursive: true })
    // Without WAL the database stays a single file, which read-only connections can always open.
    return yield* SqliteClient.make({ filename: databasePath, foreignKeys: true, disableWAL: true })
  }),
).pipe(Layer.provide(Reactivity.layer))

/** The reviews database, created when missing. */
export const WritableDatabase = migrations.pipe(Layer.provideMerge(writableClient))

/** The reviews database for the commands that only look; it is an error when there is none. */
export const ReadOnlyDatabase = Layer.effect(
  SqlClient.SqlClient,
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const { databasePath } = yield* Paths
    if (!(yield* fs.exists(databasePath))) return yield* new NoReviewsYetError({ path: databasePath })
    return yield* SqliteClient.make({ filename: databasePath, readonly: true })
  }),
).pipe(Layer.provide(Reactivity.layer))
