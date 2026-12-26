import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  // With uncommitted = 1, commit_hash is the commit the changes sit on, not what was reviewed.
  // overall and blocked are null when the review had no valid verdict.
  yield* sql`CREATE TABLE reviews (
    id INTEGER PRIMARY KEY,
    created_at TEXT NOT NULL,
    repository TEXT NOT NULL,
    commit_hash TEXT,
    uncommitted INTEGER NOT NULL CHECK (uncommitted IN (0, 1)),
    source_thread_id TEXT,
    review_thread_id TEXT NOT NULL UNIQUE,
    provider TEXT,
    model TEXT,
    prompt TEXT NOT NULL,
    body TEXT NOT NULL,
    overall INTEGER CHECK (overall BETWEEN 1 AND 5),
    blocked INTEGER CHECK (blocked IN (0, 1))
  ) STRICT`
  yield* sql`CREATE TABLE ratings (
    review_id INTEGER NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    stars INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5),
    PRIMARY KEY (review_id, name)
  ) STRICT`
  yield* sql`CREATE TABLE issues (
    id INTEGER PRIMARY KEY,
    review_id INTEGER NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
    severity INTEGER NOT NULL CHECK (severity BETWEEN 1 AND 3),
    description TEXT NOT NULL,
    blocking INTEGER NOT NULL CHECK (blocking IN (0, 1)),
    required_change TEXT,
    CHECK (blocking = 0 OR required_change IS NOT NULL)
  ) STRICT`
  yield* sql`CREATE INDEX reviews_by_repository ON reviews (repository, created_at)`
  yield* sql`CREATE INDEX issues_by_review ON issues (review_id)`
})
