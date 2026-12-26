#!/usr/bin/env bun
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Effect, Layer } from "effect"
import { Command } from "effect/cli"
import pkg from "../package.json" with { type: "json" }
import { judgeCommand } from "./command.ts"
import { ReadOnlyDatabase, WritableDatabase } from "./database.ts"
import { Paths } from "./paths.ts"
import { issuesCommand, ratingsCommand, reviewsCommand, showCommand, sqlCommand } from "./queries.ts"

const mainLayer = Paths.layer.pipe(Layer.provideMerge(BunServices.layer))

const command = judgeCommand.pipe(
  Command.provide(WritableDatabase),
  Command.withSubcommands([
    reviewsCommand.pipe(Command.provide(ReadOnlyDatabase)),
    showCommand.pipe(Command.provide(ReadOnlyDatabase)),
    issuesCommand.pipe(Command.provide(ReadOnlyDatabase)),
    ratingsCommand.pipe(Command.provide(ReadOnlyDatabase)),
    sqlCommand.pipe(Command.provide(ReadOnlyDatabase)),
  ]),
)

BunRuntime.runMain(
  Command.run(command, { version: pkg.version }).pipe(
    // oxlint-disable-next-line effecttsgo/strict-effect-provide -- the program's entry point
    Effect.provide(mainLayer),
  ),
)
