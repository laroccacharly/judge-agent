# judge-agent

Has an agent review a git repository in a [T3 Code](https://github.com/pingdotgg/t3code) thread: the uncommitted changes, or the last commit when there are none. Each review rates the change from 1 to 5 stars, lists its issues and says whether any should block it. Reviews are saved in `~/.judge-agent/judge.db`; `judge-agent --help` lists the commands that read it.

## Demo

[![judge-agent demo](https://img.youtube.com/vi/WBUgkG-pKvw/maxresdefault.jpg)](https://youtu.be/WBUgkG-pKvw)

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
