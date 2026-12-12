# Faust agent kit

Tools so that AI coding agents write correct [Faust](https://faust.grame.fr): compile and read the
exact errors, render offline and measure the sound, draw the block diagram, look up the libraries,
and skills that say how to write, check and export Faust. One install, no native Faust needed.

> Prototype 0.2.0, by GRAME. Nothing is published yet: see [Open decisions](#open-decisions).

## Contents

| Path | What it is |
| :--- | :--- |
| [`packages/faust-mcp/`](packages/faust-mcp/) | `@grame/faust-mcp`: MCP server and command line on [faustwasm](https://www.npmjs.com/package/@grame/faustwasm) (tools `compile`, `render`, `response`, `diagram`, `generate`, `lib_search`, `lib_symbol`, `lib_modules`, `docs`), and `init` to set up a project |
| [`skills/`](skills/) | skills in the open [Agent Skills](https://agentskills.io/specification) format: [`faust-dsp`](skills/faust-dsp/SKILL.md) (the write, compile, render, fix loop, the language essentials, the common mistakes of models), [`faust-libraries`](skills/faust-libraries/SKILL.md) (looking functions up), [`faust-export`](skills/faust-export/SKILL.md) (plugins, applications, firmware, code, web) |
| [`docs/`](docs/faustprobe-and-faustwasm.md) | how the measures move to `@grame/faustprobe`, and proposals for faustwasm |
| [`.claude-plugin/`](.claude-plugin/) | Claude Code plugin `faust` (the skills and the MCP server), and the marketplace `grame` that serves it from this repository |

## Install

**Claude Code** (plugin: skills and MCP server):

```text
/plugin marketplace add grame-cncm/faust-agent-kit
/plugin install faust@grame
```

**A Faust project, for any agent**: `npx -y @grame/faust-mcp init` adds a Faust section to
`AGENTS.md`, the MCP server to `.mcp.json` (and to Cursor's or VS Code's configuration with
`--clients`), and the skills to `.claude/skills/` and `.agents/skills/`.

**Other agents, by hand**: configure the MCP server `npx -y @grame/faust-mcp@0.2.0` in the client
(snippets for Claude Desktop, Cursor, VS Code, Codex and Gemini CLI in the
[package README](packages/faust-mcp/README.md#mcp-server)), and copy `skills/*` where the agent reads
skills. An agent with a shell can also use the command line directly:
`npx -y @grame/faust-mcp compile prog.dsp`.

## Try it before publication

```sh
cd packages/faust-mcp && npm install && npm test
node src/cli.js render -e 'import("stdfaust.lib"); process = os.osc(440)*0.5;'
claude mcp add faust-dev -- node "$PWD/src/cli.js"            # the server, in Claude Code
claude --plugin-dir ../..                                       # the plugin (its server needs the npm package)
```

On the 42 Faust programs of [audio-dsl-bench](https://github.com/sletz/audio-dsl-bench), all
compile and render without NaN (`node test/bench.js <dsp folder>`); `response` finds 19 of the 30
with inputs linear and time-invariant, and refuses the modulated effects, the saturations and the
noise gate, each for the right property.

## Roadmap

- **0.2** (this version): `response`, `generate`, `docs`, `init`, the skills `faust-libraries`
  and `faust-export`, a commercial filter for `lib_search`.
- **Publication**: npm and the MCP registry, the marketplace on GitHub, a section in the faustdoc
  page [Using LLMs](https://faustdoc.grame.fr/manual/llm/).
- **Measures**: switch to `@grame/faustprobe`, the TypeScript port of the faust-rs probe, when it
  is ready: `describe`, `loudness`, scheduled changes, bargraphs, polyphony with the `effect`
  ([plan](docs/faustprobe-and-faustwasm.md)).
- **0.3**: real-time playback (from [faust-mcp](https://github.com/sletz/faust-mcp)) and the browser
  ([faustbrowser-mcp](https://github.com/grame-cncm/faustbrowser-mcp)); a second plugin for faust-rs.

## Open decisions

- Names: `@grame/faust-mcp` for the package, `faust` for the plugin, `grame` for the marketplace,
  `io.github.grame-cncm/faust` for the MCP registry.
- Who publishes with the `@grame` npm account, and who maintains the kit.
- The license of the kit (LGPL-2.1-or-later is a placeholder) and of the library index it ships.
- What becomes of faust-mcp and faustbrowser-mcp: modules of the kit, or separate real-time servers.
