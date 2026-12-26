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

export interface Config {
  readonly model: Option.Option<ModelChoice>
  readonly autoSettle: boolean
}

const DEFAULT_CONFIG: Config = {
  model: Option.none(),
  autoSettle: true,
}

const autoSettle = Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(true)))

const ConfigFile = Schema.Union([
  Schema.Struct({
    ...ModelChoice.fields,
    autoSettle,
  }),
  Schema.Struct({ autoSettle }),
])

const decodeConfig = Schema.decodeUnknownEffect(Schema.fromJsonString(ConfigFile), { onExcessProperty: "error" })

const toConfig = (decoded: typeof ConfigFile.Type): Config => {
  if ("provider" in decoded) {
    return {
      model: Option.some({ provider: decoded.provider, model: decoded.model, options: decoded.options }),
      autoSettle: decoded.autoSettle,
    }
  }
  return { model: Option.none(), autoSettle: decoded.autoSettle }
}

/** Settings from config.json; defaults to T3 Code's model and auto-settling finished threads. */
export const loadConfig = Effect.fn("config.load")(function* (): Effect.fn.Return<
  Config,
  ConfigFileError | PlatformError.PlatformError,
  FileSystem.FileSystem | Paths
> {
  const fs = yield* FileSystem.FileSystem
  const { configPath } = yield* Paths
  if (!(yield* fs.exists(configPath))) return DEFAULT_CONFIG
  const text = yield* fs.readFileString(configPath)
  return yield* decodeConfig(text).pipe(
    Effect.mapBoth({
      onSuccess: toConfig,
      onFailure: (error) => new ConfigFileError({ path: configPath, reason: error.message }),
    }),
  )
})
