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

      const file = String.trim(ran.stdout)
      expect(file).toStartWith(`${sandbox.home}/data/repo/`)
      const report = yield* sandbox.read(file)
      expect(report).toContain(`commit: "${hash} a commit"`)
      expect(report).toContain("uncommittedChanges: false")
      expect(report).toContain('thread: "https://t3.test/thread-1"')
      expect(report).toEndWith("# Looks good\n")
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
      const saved = yield* sandbox.saved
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
      const report = yield* sandbox.read(String.trim(ran.stdout))
      expect(report).toEndWith("# Looks good\n")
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
      expect(ran.stdout).toContain("/data/repo/")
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
      const report = yield* sandbox.read(String.trim(ran.stdout))
      expect(report).toContain('thread: "thread-1"')
      expect(report).toEndWith("# Looks good\n")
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
      const saved = yield* sandbox.saved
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
