#!/usr/bin/env bun
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Effect, Layer } from "effect"
import { Command } from "effect/cli"
import pkg from "../package.json" with { type: "json" }
import { judgeCommand } from "./command.ts"
import { Paths } from "./paths.ts"

const mainLayer = Paths.layer.pipe(Layer.provideMerge(BunServices.layer))

BunRuntime.runMain(
  Command.run(judgeCommand, { version: pkg.version }).pipe(
    // oxlint-disable-next-line effecttsgo/strict-effect-provide -- the program's entry point
    Effect.provide(mainLayer),
  ),
)
