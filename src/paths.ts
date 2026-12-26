import { homedir } from "node:os"
import { Config, Context, Effect, Layer, Path } from "effect"

export interface PathsShape {
  readonly join: Path.Path["join"]
  readonly resolve: Path.Path["resolve"]
  readonly basename: Path.Path["basename"]
  readonly configPath: string
  readonly home: string
  readonly databasePath: string
}

export class Paths extends Context.Service<Paths, PathsShape>()("judge-agent/paths") {
  static readonly layer: Layer.Layer<Paths, Config.ConfigError, Path.Path> = Layer.effect(
    Paths,
    Effect.gen(function* () {
      const path = yield* Path.Path
      const home = yield* Config.String("JUDGE_AGENT_HOME").pipe(
        Config.withDefault(path.join(homedir(), ".judge-agent")),
        Config.map((folder) => path.resolve(folder)),
      )
      return Paths.of({
        join: path.join,
        resolve: path.resolve,
        basename: path.basename,
        configPath: path.join(home, "config.json"),
        home,
        databasePath: path.join(home, "judge.db"),
      })
    }),
  )
}
