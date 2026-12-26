import { expect, test } from "bun:test"
import { Effect, String } from "effect"
import { makeSandbox, runTest } from "./harness.ts"

test("reviews the last commit of a clean repository and saves the review", () =>
  runTest(
    Effect.gen(function* () {
      const sandbox = yield* makeSandbox
      const hash = yield* sandbox.commit("one\n")
      const ran = yield* sandbox.judge("new-project", sandbox.repo)

      expect(ran.exitCode).toBe(0)
      expect(ran.stderr).toContain(`Added ${sandbox.repo} to T3 Code.`)
      expect(ran.stderr).not.toContain("WARNING")
      const prompt = yield* sandbox.sent("prompt")
      expect(prompt).toContain(`only the last commit in this repository, ${hash}`)

      expect(prompt).toContain("- simplicity: ")

      expect(ran.stdout).toStartWith("Review 1")
      expect(ran.stdout).toContain("★★★★☆")
      // Only the verdict's own block leaves the text.
      expect(ran.stdout).toEndWith('# Looks good\n\n```json\n{"an":"example"}\n```\n\nDone.\n')
      const reviews = yield* sandbox.query("SELECT * FROM reviews")
      expect(reviews).toEqual([
        expect.objectContaining({
          id: 1,
          repository: sandbox.repo,
          commit_hash: hash,
          uncommitted: 0,
          source_thread_id: null,
          review_thread_id: "thread-1",
          provider: "codex",
          model: "gpt",
          prompt: String.trimEnd(prompt),
          overall: 4,
          blocked: 0,
        }),
      ])
      const ratings = yield* sandbox.query("SELECT name, stars FROM ratings WHERE review_id = 1 ORDER BY stars, name")
      expect(ratings).toEqual([
        { name: "correctness", stars: 2 },
        { name: "reliability", stars: 3 },
        { name: "design", stars: 4 },
        { name: "simplicity", stars: 4 },
        { name: "readability", stars: 5 },
      ])
      const calls = yield* sandbox.sent("calls")
      expect(calls).toContain("thread settle thread-1")
    }),
  ))

test("reviews the uncommitted changes when there are any, from a folder inside the repository", () =>
  runTest(
    Effect.gen(function* () {
      const sandbox = yield* makeSandbox
      yield* sandbox.commit("one\n")
      yield* sandbox.write("untracked.txt", "new\n")
      const ran = yield* sandbox.judge("known-project", `${sandbox.repo}/.git/..`)

      expect(ran.exitCode).toBe(0)
      expect(ran.stderr).not.toContain("Added")
      const prompt = yield* sandbox.sent("prompt")
      expect(prompt).toContain("current uncommitted changes")
      const calls = yield* sandbox.sent("calls")
      expect(calls).toContain(`thread start ${sandbox.repo} -`)
      const reviews = yield* sandbox.query("SELECT uncommitted FROM reviews")
      expect(reviews).toEqual([{ uncommitted: 1 }])
    }),
  ))

test("a custom prompt replaces the default one but keeps the rule not to edit", () =>
  runTest(
    Effect.gen(function* () {
      const sandbox = yield* makeSandbox
      yield* sandbox.commit("one\n")
      const args = [
        "--prompt=--only look at naming",
        "--provider",
        "codex",
        "--model",
        "gpt",
        "--option",
        "effort=high",
      ]
      const ran = yield* sandbox.judge("known-project", ...args, sandbox.repo)

      expect(ran.exitCode).toBe(0)
      const prompt = yield* sandbox.sent("prompt")
      expect(prompt).toStartWith("--only look at naming\n")
      expect(prompt).not.toContain("last commit")
      expect(prompt).toContain("do not edit")
      expect(prompt).toContain("- simplicity: ")
      const calls = yield* sandbox.sent("calls")
      expect(calls).toContain("--provider codex --model gpt --option effort=high --wait --json")
    }),
  ))

test("warns when the judge edits a file that already had changes, and leaves the index alone", () =>
  runTest(
    Effect.gen(function* () {
      const sandbox = yield* makeSandbox
      yield* sandbox.commit("one\n")
      yield* sandbox.write("file.txt", "two\n")
      const ran = yield* sandbox.judge("edits", sandbox.repo)

      expect(ran.exitCode).toBe(0)
      expect(ran.stderr).toContain("WARNING: the repository changed during the review:\n  M\tfile.txt")
      const staged = yield* sandbox.git("diff", "--cached", "--name-only")
      expect(staged).toBe("")
      const saved = yield* sandbox.query("SELECT id FROM reviews")
      expect(saved).toHaveLength(1)
    }),
  ))

test("the config sets the judge, --option adds to its options and --model replaces it", () =>
  runTest(
    Effect.gen(function* () {
      const sandbox = yield* makeSandbox
      yield* sandbox.commit("one\n")
      yield* sandbox.configure('{"provider":"pi","model":"astra","options":{"thinking":"low"}}')
      yield* sandbox.judge("known-project", sandbox.repo)
      yield* sandbox.judge("known-project", "--option", "thinking=high", sandbox.repo)
      yield* sandbox.judge("known-project", "--provider", "codex", "--model", "gpt", sandbox.repo)

      const calls = yield* sandbox.sent("calls")
      expect(calls).toContain("--provider pi --model astra --option thinking=low --wait")
      expect(calls).toContain("--provider pi --model astra --option thinking=high --wait")
      expect(calls).toContain("--provider codex --model gpt --wait")
    }),
  ))

test("a config with a mistake is an error that names the file", () =>
  runTest(
    Effect.gen(function* () {
      const sandbox = yield* makeSandbox
      yield* sandbox.commit("one\n")
      yield* sandbox.configure('{"provider":"pi","modle":"astra"}')
      const ran = yield* sandbox.judge("known-project", sandbox.repo)

      expect(ran.exitCode).toBe(1)
      expect(ran.stderr).toContain(`${sandbox.home}/config.json is not valid`)
    }),
  ))

test("autoSettle: false leaves the thread unsettled, even without a configured model", () =>
  runTest(
    Effect.gen(function* () {
      const sandbox = yield* makeSandbox
      yield* sandbox.commit("one\n")
      yield* sandbox.configure('{"autoSettle":false}')
      const ran = yield* sandbox.judge("known-project", sandbox.repo)

      expect(ran.exitCode).toBe(0)
      const calls = yield* sandbox.sent("calls")
      expect(calls).not.toContain("thread settle")
    }),
  ))

test("autoSettle: false is respected alongside a configured model or CLI override", () =>
  runTest(
    Effect.gen(function* () {
      const sandbox = yield* makeSandbox
      yield* sandbox.commit("one\n")
      yield* sandbox.configure('{"provider":"pi","model":"astra","autoSettle":false}')
      const fromConfig = yield* sandbox.judge("known-project", sandbox.repo)
      const fromFlags = yield* sandbox.judge("known-project", "--provider", "codex", "--model", "gpt", sandbox.repo)

      expect([fromConfig.exitCode, fromFlags.exitCode]).toEqual([0, 0])
      const calls = yield* sandbox.sent("calls")
      expect(calls).toContain("--provider pi --model astra --wait")
      expect(calls).toContain("--provider codex --model gpt --wait")
      expect(calls).not.toContain("thread settle")
    }),
  ))

test("saves a finished review even when settling the thread fails", () =>
  runTest(
    Effect.gen(function* () {
      const sandbox = yield* makeSandbox
      yield* sandbox.commit("one\n")
      const ran = yield* sandbox.judge("no-settle", sandbox.repo)

      expect(ran.exitCode).toBe(0)
      expect(ran.stderr).toContain("could not settle the thread")
      const reviews = yield* sandbox.query("SELECT id FROM reviews")
      expect(reviews).toEqual([{ id: 1 }])
    }),
  ))

test("warns about edits even when the review fails, including to tracked files that are ignored", () =>
  runTest(
    Effect.gen(function* () {
      const sandbox = yield* makeSandbox
      yield* sandbox.commit("one\n")
      yield* sandbox.write(".gitignore", "file.txt\n")
      yield* sandbox.write("file.txt", "two\n")
      const ran = yield* sandbox.judge("edits-and-fails", sandbox.repo)

      expect(ran.exitCode).toBe(1)
      expect(ran.stderr).toContain("M\tfile.txt")
      expect(ran.stderr).toContain("out of credits")
    }),
  ))

test("still prints the saved review when the repository cannot be checked afterwards", () =>
  runTest(
    Effect.gen(function* () {
      const sandbox = yield* makeSandbox
      yield* sandbox.commit("one\n")
      const ran = yield* sandbox.judge("breaks-git", sandbox.repo)

      expect(ran.exitCode).toBe(0)
      expect(ran.stderr).toContain("could not check whether the repository changed")
      expect(ran.stdout).toContain("# Looks good")
    }),
  ))

test("warns when the judge stages files", () =>
  runTest(
    Effect.gen(function* () {
      const sandbox = yield* makeSandbox
      yield* sandbox.write("file.txt", "first\n")
      const ran = yield* sandbox.judge("stages", sandbox.repo)

      expect(ran.exitCode).toBe(0)
      expect(ran.stderr).toContain("the staged changes are different")
    }),
  ))

test("warns when only the staged content of a file changes", () =>
  runTest(
    Effect.gen(function* () {
      const sandbox = yield* makeSandbox
      yield* sandbox.commit("one\n")
      yield* sandbox.write("file.txt", "two\n")
      yield* sandbox.git("add", "file.txt")
      yield* sandbox.write("file.txt", "three\n")
      const ran = yield* sandbox.judge("restages", sandbox.repo)

      expect(ran.stderr).toContain("the staged changes are different")
      expect(ran.stderr).not.toContain("file.txt")
    }),
  ))

test("saves a finished review even when its thread cannot be looked up", () =>
  runTest(
    Effect.gen(function* () {
      const sandbox = yield* makeSandbox
      yield* sandbox.commit("one\n")
      const ran = yield* sandbox.judge("no-details", sandbox.repo)

      expect(ran.exitCode).toBe(0)
      expect(ran.stderr).toContain("could not look up the thread")
      const reviews = yield* sandbox.query("SELECT review_thread_id, provider, model FROM reviews")
      expect(reviews).toEqual([{ review_thread_id: "thread-1", provider: null, model: null }])
    }),
  ))

test.each([
  ["failed", "ended as failed: out of credits"],
  ["waiting", "waiting for an answer in thread thread-1"],
  ["partial", "ended as interrupted"],
  ["usage", "--option 'x' is not id=value."],
  ["offline", "No running T3 Code server"],
] as const)("a review that is %s fails with the reason and saves nothing", (mode, message) =>
  runTest(
    Effect.gen(function* () {
      const sandbox = yield* makeSandbox
      yield* sandbox.commit("one\n")
      const ran = yield* sandbox.judge(mode, sandbox.repo)

      expect(ran.exitCode).toBe(1)
      expect(ran.stderr).toContain(message)
      expect(ran.stdout).toBe("")
      const saved = yield* sandbox.query("SELECT id FROM reviews")
      expect(saved).toEqual([])
      const calls = yield* sandbox.sent("calls")
      expect(calls).not.toContain("thread settle")
    }),
  ),
)

test("fails before starting a thread when there is nothing to review or the input is wrong", () =>
  runTest(
    Effect.gen(function* () {
      const sandbox = yield* makeSandbox
      const empty = yield* sandbox.judge("new-project", sandbox.repo)
      const outside = yield* sandbox.judge("new-project", sandbox.dir)
      const usage = yield* sandbox.judge("new-project", "--model", "gpt", sandbox.repo)

      expect(empty.stderr).toContain("has no commit and no changes to review")
      expect(outside.stderr).toContain("is not a folder inside a git repository")
      expect(usage.stderr).toContain("--provider and --model go together")
      expect([empty.exitCode, outside.exitCode, usage.exitCode]).toEqual([1, 1, 1])
      const calls = yield* sandbox.sent("calls").pipe(Effect.orElseSucceed(() => ""))
      expect(calls).toBe("")
    }),
  ))

test("a blocking issue blocks the review and says what must change", () =>
  runTest(
    Effect.gen(function* () {
      const sandbox = yield* makeSandbox
      yield* sandbox.commit("one\n")
      const ran = yield* sandbox.judge("blocks", "--source-thread", "author-1", sandbox.repo)

      expect(ran.exitCode).toBe(0)
      expect(ran.stdout).toContain("BLOCKED")
      expect(ran.stdout).toContain("- [high, BLOCKING] Loses data\n  Required change: Write before deleting")
      const reviews = yield* sandbox.query("SELECT source_thread_id, blocked FROM reviews")
      expect(reviews).toEqual([{ source_thread_id: "author-1", blocked: 1 }])
      const issues = yield* sandbox.query("SELECT severity, edge_case, blocking, required_change FROM issues ORDER BY id")
      expect(issues).toEqual([
        { severity: 1, edge_case: 1, blocking: 0, required_change: null },
        { severity: 3, edge_case: 0, blocking: 1, required_change: "Write before deleting" },
      ])
    }),
  ))

test.each(["no-verdict", "no-change-named", "six-stars", "text-after-verdict"] as const)(
  "a review with a missing or invalid verdict (%s) is saved without one",
  (mode) =>
    runTest(
      Effect.gen(function* () {
        const sandbox = yield* makeSandbox
        yield* sandbox.commit("one\n")
        const ran = yield* sandbox.judge(mode, sandbox.repo)

        expect(ran.exitCode).toBe(0)
        expect(ran.stderr).toContain("no valid ratings and issues")
        expect(ran.stdout).toContain("unknown")
        expect(ran.stdout).toContain("# Looks good")
        const reviews = yield* sandbox.query("SELECT overall, blocked FROM reviews")
        expect(reviews).toEqual([{ overall: null, blocked: null }])
        const issues = yield* sandbox.query("SELECT id FROM issues")
        expect(issues).toEqual([])
      }),
    ),
)

test("a verdict with Windows line endings is read too", () =>
  runTest(
    Effect.gen(function* () {
      const sandbox = yield* makeSandbox
      yield* sandbox.commit("one\n")
      const ran = yield* sandbox.judge("crlf", sandbox.repo)

      expect(ran.stderr).not.toContain("no valid ratings and issues")
      const reviews = yield* sandbox.query("SELECT overall, blocked FROM reviews")
      expect(reviews).toEqual([{ overall: 4, blocked: 0 }])
    }),
  ))

test("the query commands list, filter and show what is saved", () =>
  runTest(
    Effect.gen(function* () {
      const sandbox = yield* makeSandbox
      yield* sandbox.commit("one\n")
      yield* sandbox.judge("known-project", sandbox.repo)
      yield* sandbox.judge("blocks", sandbox.repo)
      const look = (...args: ReadonlyArray<string>) =>
        sandbox.judge("offline", ...args).pipe(Effect.map(({ stdout }) => stdout))

      const all = yield* look("reviews", "--repo", sandbox.repo)
      expect(all).toMatch(/\n2 .*★★☆☆☆ +BLOCKED +codex\/gpt\n1 .*★★★★☆ +ok/)
      const blocked = yield* look("reviews", "--blocked", "--json")
      expect(JSON.parse(blocked)).toEqual([expect.objectContaining({ id: 2, blocked: 1 })])
      const newest = yield* look("show")
      expect(newest).toStartWith("Review 2")
      const first = yield* look("show", "1")
      expect(first).toStartWith("Review 1")
      const issues = yield* look("issues")
      expect(issues).toMatch(/^Review 2\n- \[high, BLOCKING\] Loses data\n.*\n- \[low, edge case\] Vague name\n$/)
      const severe = yield* look("issues", "--min-severity", "medium")
      expect(severe).not.toContain("Vague name")
      const ofFirst = yield* look("issues", "--review", "1")
      expect(ofFirst).toBe("No issues.\n")
      const averages = yield* look("ratings")
      expect(averages).toMatch(/\noverall +3\.0 +2\ncorrectness +2\.0 +2\n/)
      const csv = `${sandbox.dir}/out.csv`
      const summary = yield* look("sql", "SELECT id, overall FROM reviews ORDER BY id", "--output", csv)
      expect(summary).toBe(`2 rows written to ${csv}\n`)
      const table = yield* sandbox.read(csv)
      expect(table).toBe("id,overall\n1,4\n2,2\n")
    }),
  ))

test("the query commands never write, and say what is wrong", () =>
  runTest(
    Effect.gen(function* () {
      const sandbox = yield* makeSandbox
      const early = yield* sandbox.judge("offline", "reviews")
      expect(early.stderr).toContain("No review is saved yet")

      yield* sandbox.commit("one\n")
      yield* sandbox.judge("known-project", sandbox.repo)
      const vacuum = yield* sandbox.judge("offline", "sql", `VACUUM INTO '${sandbox.dir}/copy.db'`)
      const remove = yield* sandbox.judge("offline", "sql", "WITH one AS (SELECT 1) DELETE FROM reviews")
      const typo = yield* sandbox.judge("offline", "sql", "SELECT nope FROM reviews")
      const missing = yield* sandbox.judge("offline", "show", "9")

      expect(vacuum.stderr).toContain("must start with SELECT or WITH")
      expect(remove.stderr).toContain("readonly database")
      expect(typo.stderr).toContain("no such column: nope")
      expect(missing.stderr).toContain("There is no review 9")
      const exitCodes = [early, vacuum, remove, typo, missing].map(({ exitCode }) => exitCode)
      expect(exitCodes).toEqual([1, 1, 1, 1, 1])
      const reviews = yield* sandbox.query("SELECT id FROM reviews")
      expect(reviews).toEqual([{ id: 1 }])
    }),
  ))
