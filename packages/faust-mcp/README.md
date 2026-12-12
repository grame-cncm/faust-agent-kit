# @grame/faust-mcp

Faust for coding agents. An [MCP](https://modelcontextprotocol.io) server and a command-line tool
that let an agent (Claude Code, Codex, Cursor, Copilot, Gemini CLI...) compile a
[Faust](https://faust.grame.fr) DSP program, read the exact errors, render it offline and measure
the sound, draw its block diagram and look up the functions of the Faust libraries.

It runs on [faustwasm](https://www.npmjs.com/package/@grame/faustwasm), the Faust compiler in
WebAssembly, with the same libraries as the [Faust IDE](https://faustide.grame.fr): Node.js 18 or
later is all it needs, with no native Faust install.

> Prototype (0.3.0), not published yet. Part of the
> [Faust agent kit](https://github.com/grame-cncm/faust-agent-kit).

## Tools

| MCP tool | CLI | What it does |
| :--- | :--- | :--- |
| `compile` | `compile FILE` | compiles; on success the number of inputs and outputs, the controls (address, kind, init, min, max, step), the metadata and the versions of the libraries used; on failure the compiler's error, with its line |
| `render` | `render FILE` | renders offline with controls set (`--param`), changed at given frames (`--at`), and an input signal (`none`, `impulse[:CH]`, `noise[:SEED]`, `dc`, `sine:HZ`, a `.wav`), or plays notes and chords on a polyphonic instrument with its `effect` (`--nvoices`, `--note`, `--chord`); measures each channel: peak and RMS (linear, dB), DC, NaN/Inf and the first one, samples above 1, subnormals, time of the last sample above -60 dB of the peak, dominant frequency, spectral centroid; the bargraphs; descriptors on request (`--describe attack,decay:30,sustain:A..B,centroid,width,lufs,lufs-momentary,lufs-short,lra,sample-peak,true-peak`); can write a float WAV |
| `response` | `response FILE` | frequency response of a linear program (filter, equalizer, reverb): magnitude in dB and phase per output at log-spaced frequencies, after checking that the program is linear and time-invariant; a refusal names the property, the frame and the usual cause (faustprobe `--freqresp`) |
| `sweep` | `sweep FILE` | one render per point of a sweep (every combination of control values, or a CSV of points), each output reduced to `rms`, `peak`, `energy`, `dc`, `f0`, `sfdr` or `thd` |
| `compare` | `compare FILE --other FILE2` | renders two programs, or one with two settings (`--set-a`, `--set-b`), with the same input, and compares them sample by sample: agreement within a tolerance, largest differences, first frame beyond |
| `probe` | `probe FILE -- ARGS` | the faustprobe command line itself, in memory: `--eval EXPR`, `--check block\|reset\|width\|determinism\|all`, `--list-params`, sample dumps, `--ref FILE`... |
| `diagram` | `diagram FILE` | writes the SVG block diagrams into a folder |
| `generate` | `generate FILE` | Cmajor or WebAssembly text code (the backends of the WebAssembly compiler) |
| `lib_search` | `lib-search WORDS` | searches the 1385 documented functions of the libraries by words, module, and number of input and output signals |
| `lib_symbol` | `lib-symbol NAME` | full documentation of a function: usage, parameters, io measured by the compiler, license, notes, references, test code, source |
| `lib_modules` | `lib-modules` | the library modules, their prefixes and licenses |
| `docs` | `docs WORDS` | the Faust manual from the `llms.txt` of faustdoc.grame.fr and faust.grame.fr: search the sections, read a page or one section (cached for a day) |
| | `init [DIR]` | sets up a Faust project for agents (below) |
| `version` | `version` | versions of Faust, faustwasm, faustprobe and the kit |

A program is given as `code`, or as a `file`: the `.lib` and `.dsp` files of its folder can then be
imported.

## Command line

```sh
npx -y @grame/faust-mcp compile synth.dsp
npx -y @grame/faust-mcp render synth.dsp --param freq=220 --param gate=1 --seconds 2 --wav synth.wav
npx -y @grame/faust-mcp render reverb.dsp --input impulse --seconds 4
npx -y @grame/faust-mcp render -e 'import("stdfaust.lib"); process = fi.lowpass(2, 1000);' --input noise
npx -y @grame/faust-mcp render poly.dsp --nvoices 8 --chord 60,64,67@0..24000 --seconds 2 --describe attack,decay:30,lufs,true-peak
npx -y @grame/faust-mcp render synth.dsp --param gate=1 --at 24000 gate=0 --seconds 1.5
npx -y @grame/faust-mcp sweep osc.dsp --sweep freq=110,440,1760 --reduce f0
npx -y @grame/faust-mcp sweep drive.dsp --input sine:1000 --sweep drive=0,10,20 --reduce thd --f0 1000
npx -y @grame/faust-mcp compare optimized.dsp --other original.dsp --input noise --rel-tolerance 1e-6
npx -y @grame/faust-mcp probe filter.dsp -- --check all -n 4800
npx -y @grame/faust-mcp lib-search stereo reverb --inputs 2 --outputs 2
npx -y @grame/faust-mcp lib-symbol re.jpverb
npx -y @grame/faust-mcp response eq.dsp --param gain=6 --points 12
npx -y @grame/faust-mcp response slow.dsp --param fc=500 --settle 96000   # smoothing slower than the default half second
npx -y @grame/faust-mcp generate synth.dsp --lang cmajor -o synth.cmajor
npx -y @grame/faust-mcp docs pattern matching
npx -y @grame/faust-mcp docs --page manual/syntax --section "Recursive Composition"
npx -y @grame/faust-mcp diagram synth.dsp --out synth-svg
npx -y @grame/faust-mcp --help
```

The output is JSON; the exit status is 1 when the result has `"ok": false`.

## Setting up a project

```sh
npx -y @grame/faust-mcp init [DIR] [--clients claude,cursor,vscode] [--skills claude,agents] [--dry-run] [--force]
```

- adds a "Faust" section to `AGENTS.md` (created if missing; replaced in place on a new run), and
  says so when a `CLAUDE.md` does not import it;
- adds the `faust` server to `.mcp.json` (Claude Code; `--clients` also `.cursor/mcp.json`,
  `.vscode/mcp.json`), keeping the other servers and an existing `faust` entry unless `--force`;
- copies the skills `faust-dsp`, `faust-libraries` and `faust-export` into `.claude/skills/` and
  `.agents/skills/`, keeping existing ones unless `--force`.

`--dry-run` reports what it would do. Running it twice changes nothing.

## MCP server

Without arguments and with stdin not a terminal (or with `serve`), `faust-mcp` is an MCP server on
stdio. Pin the version in the configuration, so that an update is a decision. Examples (check the
documentation of your client):

**Claude Code**: install the `faust` plugin of the kit (server and skill together), or

```sh
claude mcp add faust -- npx -y @grame/faust-mcp@0.3.0
```

**Claude Desktop** (`claude_desktop_config.json`), **Cursor** (`.cursor/mcp.json`), **Gemini CLI**
(`settings.json`):

```json
{
  "mcpServers": {
    "faust": { "command": "npx", "args": ["-y", "@grame/faust-mcp@0.3.0"] }
  }
}
```

**VS Code** (`.vscode/mcp.json`):

```json
{
  "servers": {
    "faust": { "type": "stdio", "command": "npx", "args": ["-y", "@grame/faust-mcp@0.3.0"] }
  }
}
```

**Codex** (`~/.codex/config.toml`):

```toml
[mcp_servers.faust]
command = "npx"
args = ["-y", "@grame/faust-mcp@0.3.0"]
```

## Library documentation index

`data/faust-doc/` is built from the very `.lib` files embedded in the installed faustwasm, so the
documentation matches the libraries the compiler uses. To rebuild it after a faustwasm update (needs
python3, a [faustlibraries](https://github.com/grame-cncm/faustlibraries) checkout for its index
builder, and a native `faust` to measure the io counts, else they are guessed):

```sh
FAUSTLIBRARIES=~/src/faustlibraries npm run update-lib-index
```

## Limits of 0.3.0

- Notes and chords drive the `freq`, `gain` and `gate` controls of the voices; other MIDI
  messages (pitch bend, controllers) are not simulated.
- `response` checks time invariance with a short shift and two long ones (23.71 % and 41.29 % of
  the window): a modulation slower than the window, or whose period divides a shift, can still pass.
- `response` tests linearity with impulses of amplitude 1 and below: a compressor or a gate whose
  threshold they do not reach passes as linear.
- `generate` has only the backends of the WebAssembly compiler (Cmajor, wast); other languages
  need a native faust.
- `generate` with Cmajor can fail on some calls in a long session: the Cmajor backend of the
  WebAssembly libfaust (faustwasm 0.24.1) throws `length_error` on some repeated generations
  (calls 10, 17 and 32 of 60 in one process). A new call works; the fix belongs in libfaust.
- `docs` needs the network the first time (then a one-day cache, used stale when offline).
- No real-time playback.

The measures run on `@grame/faustprobe`: see
[docs/faustprobe-and-faustwasm.md](../../docs/faustprobe-and-faustwasm.md).

## Tests

```sh
npm test                                   # unit tests (FAUST_MCP_OFFLINE=1 skips the docs test)
node test/bench.js path/to/folder/of/dsp   # compile and render every .dsp of a folder
```

## License

MIT: see [LICENSE](../../LICENSE). The library index in `data/faust-doc/` is extracted from the
documentation of the [Faust libraries](https://github.com/grame-cncm/faustlibraries), whose functions
keep their own licenses (`lib_symbol` gives each one); faustwasm is LGPL-2.1. `mcpName` (`io.github.grame-cncm/faust`) is a placeholder for
the [MCP registry](https://modelcontextprotocol.io/registry/quickstart) entry, to be fixed before
the first npm publication.
