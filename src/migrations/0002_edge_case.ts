import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  // Issues saved before this column were never classified; they count as 0.
  yield* sql`ALTER TABLE issues ADD COLUMN edge_case INTEGER NOT NULL DEFAULT 0 CHECK (edge_case IN (0, 1))`
})
