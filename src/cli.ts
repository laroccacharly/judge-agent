#!/usr/bin/env bun
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Effect, Layer } from "effect"
import { Command } from "effect/cli"
import { sqlCommand } from "effect-lib/sqlite-cli"
import pkg from "../package.json" with { type: "json" }
import { judgeCommand } from "./command.ts"
import { ReadOnlyDatabase, WritableDatabase } from "./database.ts"
import { Paths } from "./paths.ts"
import { issuesCommand, ratingsCommand, reviewsCommand, showCommand } from "./queries.ts"

const mainLayer = Paths.layer.pipe(Layer.provideMerge(BunServices.layer))

const makeCommand = (databasePath: string) =>
  judgeCommand.pipe(
    Command.provide(WritableDatabase),
    Command.withSubcommands([
      reviewsCommand.pipe(Command.provide(ReadOnlyDatabase)),
      showCommand.pipe(Command.provide(ReadOnlyDatabase)),
      issuesCommand.pipe(Command.provide(ReadOnlyDatabase)),
      ratingsCommand.pipe(Command.provide(ReadOnlyDatabase)),
      sqlCommand({ name: "judge-agent", filename: databasePath }),
    ]),
  )

BunRuntime.runMain(
  Paths.pipe(
    Effect.flatMap(({ databasePath }) => Command.run(makeCommand(databasePath), { version: pkg.version })),
    // oxlint-disable-next-line effecttsgo/strict-effect-provide -- the program's entry point
    Effect.provide(mainLayer),
  ),
)
