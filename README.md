# Faust agent kit

Tools so that AI coding agents write correct [Faust](https://faust.grame.fr): compile and read the
exact errors, render offline and measure the sound, draw the block diagram, look up the libraries,
and a skill that says how to write Faust and check it. One install, no native Faust needed.

> Prototype 0.1.0, by GRAME. Nothing is published yet: see [Open decisions](#open-decisions).

## Contents

| Path | What it is |
| :--- | :--- |
| [`packages/faust-mcp/`](packages/faust-mcp/) | `@grame/faust-mcp`: MCP server and command line on [faustwasm](https://www.npmjs.com/package/@grame/faustwasm) (tools `compile`, `render`, `diagram`, `lib_search`, `lib_symbol`, `lib_modules`) |
| [`skills/faust-dsp/`](skills/faust-dsp/SKILL.md) | skill in the open [Agent Skills](https://agentskills.io/specification) format: the write, compile, render, fix loop, the language essentials, the common mistakes of models |
| [`.claude-plugin/`](.claude-plugin/) | Claude Code plugin `faust` (the skill and the MCP server), and the marketplace `grame` that serves it from this repository |

## Install

**Claude Code** (plugin: skill and MCP server):

```text
/plugin marketplace add grame-cncm/faust-agent-kit
/plugin install faust@grame
```

**Other agents**: configure the MCP server `npx -y @grame/faust-mcp@0.1.0` in the client (snippets
for Claude Desktop, Cursor, VS Code, Codex and Gemini CLI in the
[package README](packages/faust-mcp/README.md#mcp-server)), and copy `skills/faust-dsp/` where the
agent reads skills (for example `.agents/skills/` or `.claude/skills/` of a project). An agent with a
shell can also use the command line directly: `npx -y @grame/faust-mcp compile prog.dsp`.

## Try it before publication

```sh
cd packages/faust-mcp && npm install && npm test
node src/cli.js render -e 'import("stdfaust.lib"); process = os.osc(440)*0.5;'
claude mcp add faust-dev -- node "$PWD/src/cli.js"            # the server, in Claude Code
claude --plugin-dir ../..                                       # the plugin (its server needs the npm package)
```

On the 42 Faust programs of [audio-dsl-bench](https://github.com/sletz/audio-dsl-bench), all
compile and render without NaN (`node test/bench.js <dsp folder>`).

## Roadmap

- **0.2**: a `response` tool (frequency response), a `docs` tool (pages of faustdoc and
  faustlibraries through their `llms.txt`), `npx @grame/faust-mcp init` (writes an `AGENTS.md`
  section, an `.mcp.json` and the skills into a Faust project), the skills `faust-libraries` and
  `faust-export`; npm and MCP registry publication; a section in the faustdoc page
  [Using LLMs](https://faustdoc.grame.fr/manual/llm/).
- **Measures**: move `src/measure.js` to `@grame/faustprobe`, the TypeScript port of the faust-rs
  probe (LUFS, descriptors, sweeps, comparisons), shared with the Faust IDE.
- **0.3**: polyphony and the `effect` of instruments, controls changed during a render, bargraphs,
  real-time playback (from [faust-mcp](https://github.com/sletz/faust-mcp)) and the browser
  ([faustbrowser-mcp](https://github.com/grame-cncm/faustbrowser-mcp)); a second plugin for faust-rs.

## Open decisions

- Names: `@grame/faust-mcp` for the package, `faust` for the plugin, `grame` for the marketplace,
  `io.github.grame-cncm/faust` for the MCP registry.
- Who publishes with the `@grame` npm account, and who maintains the kit.
- The license of the kit (LGPL-2.1-or-later is a placeholder) and of the library index it ships.
- What becomes of faust-mcp and faustbrowser-mcp: modules of the kit, or separate real-time servers.
