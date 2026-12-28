# judge-agent

Spawns a judge agent in a [T3 Code](https://github.com/pingdotgg/t3code) thread to review changes and persists structured reviews (ratings, issues, and blockers) in a local SQLite database.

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
