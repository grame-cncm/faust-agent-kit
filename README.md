# Faust agent kit

Tools so that AI coding agents write correct [Faust](https://faust.grame.fr): compile and read the
exact errors, render offline and measure the sound, draw the block diagram, look up the libraries,
and skills that say how to write, check and export Faust. One install, no native Faust needed.

> Prototype 0.3.0, by GRAME, on npm as [`@grame/faust-mcp`](https://www.npmjs.com/package/@grame/faust-mcp)
> and in the [MCP registry](https://registry.modelcontextprotocol.io) as `io.github.grame-cncm/faust`.
> Some choices are still open: see [Open decisions](#open-decisions).

## Contents

| Path                                         | What it is                                                                                                                                                                                                                                                                                                                                                                                        |
| :------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [`packages/faust-mcp/`](packages/faust-mcp/) | `@grame/faust-mcp`: MCP server and command line on [faustwasm](https://www.npmjs.com/package/@grame/faustwasm) and [@grame/faustprobe](docs/faustprobe-and-faustwasm.md) (tools `compile`, `render`, `response`, `sweep`, `compare`, `probe`, `diagram`, `generate`, `lib_search`, `lib_symbol`, `lib_modules`, `docs`, `version`), and `init` to set up a project                                |
| [`skills/`](skills/)                         | skills in the open [Agent Skills](https://agentskills.io/specification) format: [`faust-dsp`](skills/faust-dsp/SKILL.md) (the write, compile, render, fix loop, the language essentials, the common mistakes of models), [`faust-libraries`](skills/faust-libraries/SKILL.md) (looking functions up), [`faust-export`](skills/faust-export/SKILL.md) (plugins, applications, firmware, code, web) |
| [`docs/`](docs/faustprobe-and-faustwasm.md)  | how the measures run on `@grame/faustprobe`, and proposals for faustwasm                                                                                                                                                                                                                                                                                                                          |
| [`eval/`](eval/)                             | evaluation: Claude Code on five Faust tasks without and with the kit, programs checked by measures                                                                                                                                                                                                                                                                                                |
| [`.claude-plugin/`](.claude-plugin/)         | Claude Code plugin `faust` (the skills and the MCP server), and the marketplace `grame` that serves it from this repository                                                                                                                                                                                                                                                                       |
| [`server.json`](server.json)                 | the entry of the server in the [MCP registry](https://registry.modelcontextprotocol.io) (`io.github.grame-cncm/faust`)                                                                                                                                                                                                                                                                            |
| [`plugin/`](plugin/)                         | the skills alone, as a plugin for the Claude plugin directory (no MCP server: the directory takes local servers only from verified organizations)                                                                                                                                                                                                                                                 |

## Install

**Claude Code** (plugin: skills and MCP server):

```text
/plugin marketplace add grame-cncm/faust-agent-kit
/plugin install faust@grame
```

**A Faust project, for any agent**: `npx -y @grame/faust-mcp init` adds a Faust section to
`AGENTS.md`, the MCP server to `.mcp.json` (and to Cursor's or VS Code's configuration with
`--clients`), and the skills to `.claude/skills/` and `.agents/skills/`.

**Other agents, by hand**: configure the MCP server `npx -y @grame/faust-mcp@0.3.0` in the client
(snippets for Claude Desktop, Cursor, VS Code, Codex and Gemini CLI in the
[package README](packages/faust-mcp/README.md#mcp-server)), and copy `skills/*` where the agent reads
skills. An agent with a shell can also use the command line directly:
`npx -y @grame/faust-mcp compile prog.dsp`.

## Work from the sources

```sh
# the kit from GitHub; @grame/faustprobe and @grame/faustwasm come from npm
git clone https://github.com/grame-cncm/faust-agent-kit.git
cd faust-agent-kit/packages/faust-mcp && npm install && npm test
node src/cli.js render -e 'import("stdfaust.lib"); process = os.osc(440)*0.5;'
claude mcp add faust-dev -- node "$PWD/src/cli.js"            # the server, in Claude Code
claude --plugin-dir ../..                                       # the plugin (its server is the npm package)
```

On the 42 Faust programs of [audio-dsl-bench](https://github.com/sletz/audio-dsl-bench), all
compile and render without NaN (`node test/bench.js <dsp folder>`); `response` finds 19 of the 30
with inputs linear and time-invariant, and refuses the modulated effects, the saturations and the
noise gate, each for the right property (`svf_mod`, a filter swept by a 0.5 Hz LFO, through the
long-shift time-invariance check of faustprobe).

## Roadmap

- **0.3** (this version): the measures run on `@grame/faustprobe` (0.2.0, on faustwasm 0.24.1,
  both from npm); `render` plays notes and chords through the instrument's `effect`, changes
  controls at given times, reads bargraphs and gives descriptors and BS.1770 loudness; new tools
  `sweep`, `compare` and `probe`; an [evaluation harness](eval/).
- **0.2**: `response`, `generate`, `docs`, `init`, the skills `faust-libraries` and `faust-export`,
  a commercial filter for `lib_search`.
- **Published** (0.3.0): npm, the MCP registry, the Claude Code marketplace of this repository; the
  faustdoc page [Using LLMs](https://faustdoc.grame.fr/manual/llm/#faust-agent-kit) presents the kit.
- **Next**: run the evaluation with harder tasks; the directory of Claude Code plugins.
- **0.4**: real-time playback (from [faust-mcp](https://github.com/sletz/faust-mcp)) and the browser
  ([faustbrowser-mcp](https://github.com/grame-cncm/faustbrowser-mcp)); a second plugin for faust-rs.

## Releasing

A version number appears in `packages/faust-mcp/package.json`, `server.json` (twice: the entry
and its npm package), `.claude-plugin/plugin.json` (twice: the plugin and the pinned server), the
`metadata.version` of each skill, `plugin/.claude-plugin/plugin.json`, and the README pins
(`@grame/faust-mcp@x.y.z`). Change them together. The skills are edited in `skills/` only:
`node packages/faust-mcp/scripts/sync-skills.js` (also run by `npm publish`) copies them into the
npm package and into `plugin/skills`; commit that copy. Then publish the package and tag the
release:

```sh
cd packages/faust-mcp && npm test && npm publish     # the package first: the registry checks it
git tag vX.Y.Z && git push origin vX.Y.Z             # starts the registry workflow
```

The tag starts [`publish-mcp.yml`](.github/workflows/publish-mcp.yml), which checks that the tag,
`server.json` and `package.json` agree and that npm serves that version with
`"mcpName": "io.github.grame-cncm/faust"`, then publishes `server.json` to the
[MCP registry](https://registry.modelcontextprotocol.io). It signs in with GitHub OIDC, the
identity of this repository, so it needs no token. It runs in the environment
`mcp-registry-publish` (Settings, Environments), which allows only the tags `v*` and waits for a
required reviewer to approve each run (Actions tab), since the OIDC login can publish anything
under `io.github.grame-cncm`. See [docs/publishing.md](docs/publishing.md).

By hand instead: `mcp-publisher login github --token TOKEN` with a classic token that has only
the `read:org` scope, then `mcp-publisher publish`. The interactive `mcp-publisher login github`
grants only the personal namespace: it cannot read the role in grame-cncm, and
`io.github.grame-cncm/*` needs an Owner of the organization.

## Open decisions

- What becomes of faust-mcp and faustbrowser-mcp: modules of the kit, or separate real-time servers.

## License

MIT: see [LICENSE](LICENSE). The library index shipped in `packages/faust-mcp/data/faust-doc/` is
extracted from the documentation of the [Faust libraries](https://github.com/grame-cncm/faustlibraries),
whose functions keep their own licenses; [faustwasm](https://github.com/grame-cncm/faustwasm), on
which the tools run, is LGPL-2.1.
