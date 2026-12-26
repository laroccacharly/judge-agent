import { Effect, FileSystem, Option, type PlatformError, Schema } from "effect"
import { ConfigFileError } from "./errors.ts"
import { Paths } from "./paths.ts"

/** The judge: a T3 Code provider instance, one of its models, and the options that model takes. */
export const ModelChoice = Schema.Struct({
  provider: Schema.NonEmptyString,
  model: Schema.NonEmptyString,
  options: Schema.Record(Schema.String, Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed({}))),
})
export type ModelChoice = typeof ModelChoice.Type

const decodeConfig = Schema.decodeUnknownEffect(Schema.fromJsonString(ModelChoice), { onExcessProperty: "error" })

/** The judge set in config.json; none without that file, which leaves the choice to T3 Code. */
export const configuredModel = Effect.fn("config.configuredModel")(function* (): Effect.fn.Return<
  Option.Option<ModelChoice>,
  ConfigFileError | PlatformError.PlatformError,
  FileSystem.FileSystem | Paths
> {
  const fs = yield* FileSystem.FileSystem
  const { configPath } = yield* Paths
  if (!(yield* fs.exists(configPath))) return Option.none()
  const text = yield* fs.readFileString(configPath)
  return yield* decodeConfig(text).pipe(
    Effect.mapError((error) => new ConfigFileError({ path: configPath, reason: error.message })),
    Effect.asSome,
  )
})
