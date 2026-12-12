# @grame/faust-mcp

Faust for coding agents. An [MCP](https://modelcontextprotocol.io) server and a command-line tool
that let an agent (Claude Code, Codex, Cursor, Copilot, Gemini CLI...) compile a
[Faust](https://faust.grame.fr) DSP program, read the exact errors, render it offline and measure
the sound, draw its block diagram and look up the functions of the Faust libraries.

It runs on [faustwasm](https://www.npmjs.com/package/@grame/faustwasm), the Faust compiler in
WebAssembly, with the same libraries as the [Faust IDE](https://faustide.grame.fr): Node.js 18 or
later is all it needs, with no native Faust install.

> Prototype (0.1.0), not published yet. Part of the
> [Faust agent kit](https://github.com/grame-cncm/faust-agent-kit).

## Tools

| MCP tool | CLI | What it does |
| :--- | :--- | :--- |
| `compile` | `compile FILE` | compiles; on success the number of inputs and outputs, the controls (address, kind, init, min, max, step), the metadata and the versions of the libraries used; on failure the compiler's error, with its line |
| `render` | `render FILE` | renders offline with controls set (`--param`) and an input signal (`none`, `impulse`, `noise`, `sine:FREQ`, a `.wav`), then measures each channel: peak and RMS (linear, dB), DC, NaN/Inf count, samples above 1, time of the last sample above -60 dB of the peak, dominant frequency, spectral centroid; can write a float WAV |
| `diagram` | `diagram FILE` | writes the SVG block diagrams into a folder |
| `lib_search` | `lib-search WORDS` | searches the 1385 documented functions of the libraries by words, module, and number of input and output signals |
| `lib_symbol` | `lib-symbol NAME` | full documentation of a function: usage, parameters, io measured by the compiler, license, notes, references, test code, source |
| `lib_modules` | `lib-modules` | the library modules, their prefixes and licenses |
| `version` | `version` | versions of Faust, faustwasm and the kit |

A program is given as `code`, or as a `file`: the `.lib` and `.dsp` files of its folder can then be
imported.

## Command line

```sh
npx -y @grame/faust-mcp compile synth.dsp
npx -y @grame/faust-mcp render synth.dsp --param freq=220 --param gate=1 --seconds 2 --wav synth.wav
npx -y @grame/faust-mcp render reverb.dsp --input impulse --seconds 4
npx -y @grame/faust-mcp render -e 'import("stdfaust.lib"); process = fi.lowpass(2, 1000);' --input noise
npx -y @grame/faust-mcp lib-search stereo reverb --inputs 2 --outputs 2
npx -y @grame/faust-mcp lib-symbol re.jpverb
npx -y @grame/faust-mcp diagram synth.dsp --out synth-svg
npx -y @grame/faust-mcp --help
```

The output is JSON; the exit status is 1 when the result has `"ok": false`.

## MCP server

Without arguments and with stdin not a terminal (or with `serve`), `faust-mcp` is an MCP server on
stdio. Pin the version in the configuration, so that an update is a decision. Examples (check the
documentation of your client):

**Claude Code**: install the `faust` plugin of the kit (server and skill together), or

```sh
claude mcp add faust -- npx -y @grame/faust-mcp@0.1.0
```

**Claude Desktop** (`claude_desktop_config.json`), **Cursor** (`.cursor/mcp.json`), **Gemini CLI**
(`settings.json`):

```json
{
  "mcpServers": {
    "faust": { "command": "npx", "args": ["-y", "@grame/faust-mcp@0.1.0"] }
  }
}
```

**VS Code** (`.vscode/mcp.json`):

```json
{
  "servers": {
    "faust": { "type": "stdio", "command": "npx", "args": ["-y", "@grame/faust-mcp@0.1.0"] }
  }
}
```

**Codex** (`~/.codex/config.toml`):

```toml
[mcp_servers.faust]
command = "npx"
args = ["-y", "@grame/faust-mcp@0.1.0"]
```

## Library documentation index

`data/faust-doc/` is built from the very `.lib` files embedded in the installed faustwasm, so the
documentation matches the libraries the compiler uses. To rebuild it after a faustwasm update (needs
python3, a [faustlibraries](https://github.com/grame-cncm/faustlibraries) checkout for its index
builder, and a native `faust` to measure the io counts, else they are guessed):

```sh
FAUSTLIBRARIES=~/src/faustlibraries npm run update-lib-index
```

## Limits of 0.1.0

- `render` runs the program as one voice: the `effect` of a polyphonic instrument is not applied,
  and MIDI is not simulated (set `freq`, `gain`, `gate` by hand).
- Controls are set once, before the render; bargraphs are not read.
- No real-time playback.

## Tests

```sh
npm test                                   # unit tests
node test/bench.js path/to/folder/of/dsp   # compile and render every .dsp of a folder
```

## License

LGPL-2.1-or-later (to be confirmed). `mcpName` (`io.github.grame-cncm/faust`) is a placeholder for
the [MCP registry](https://modelcontextprotocol.io/registry/quickstart) entry, to be fixed before
the first npm publication.
