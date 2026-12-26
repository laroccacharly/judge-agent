# judge-agent

Has an agent review a git repository in a [T3 Code](https://github.com/pingdotgg/t3code) thread: the uncommitted changes, or the last commit when there are none. Reviews are saved in `~/.judge-agent/data/`.

## Requirements

- [Bun](https://bun.sh) 1.5+
- git
- T3 Code running, with its `t3` command installed

## Installation

```sh
bun install && bun run build && bun link
judge-agent --help
```

Settings live in `~/.judge-agent/config.json`; without that file, T3 Code's default model is used and finished threads are settled automatically (`"autoSettle": false` keeps them open):

```json
{ "provider": "pi", "model": "openai/gpt-6.3-astra", "options": { "thinking": "low" }, "autoSettle": true }
```
