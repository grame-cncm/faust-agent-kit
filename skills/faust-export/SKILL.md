---
name: faust-export
description: Turn a Faust DSP program into something that runs - a plugin (VST, AU, CLAP, LV2, JUCE), a standalone application, a Max, Pd, SuperCollider, VCV Rack or Csound object, embedded firmware (Daisy, Teensy, ESP32, Bela, Raspberry Pi), a web page or Web Audio node, or code in C++, C, Rust, Cmajor and other languages - with the faust2xxx scripts, the -lang backends of the compiler, the remote compilation service or faustwasm. Use it whenever a Faust program has to be exported, built, deployed or embedded, or when choosing how to ship it.
license: LGPL-2.1-or-later
compatibility: The faust-mcp tools need Node.js 18 or later; native targets need a Faust installation (faust and its faust2xxx scripts) and the SDK of the target, or the remote compilation service.
metadata:
  author: GRAME-CNCM
  version: "0.3.0"
  homepage: https://faustdoc.grame.fr
---

# Exporting a Faust program

The same `.dsp` file becomes a plugin, an application, firmware or a web page: the compiler
translates it into a language, and an *architecture file* wraps the generated code for a target.
First make sure the program compiles and sounds right (the `faust-dsp` skill), then choose a way
to ship it.

## Choose the way

| Goal | Way | Needs |
| :--- | :--- | :--- |
| a plugin, an application, an object for another environment, firmware | a `faust2xxx` script | native Faust and the target's SDK |
| the same, without installing SDKs, or for another platform | the remote compilation service | network; sends the source to GRAME's server |
| code to put in your own project | `faust -lang LANG` | native Faust |
| Cmajor or WebAssembly code, with no install | the `generate` tool of faust-mcp | Node.js |
| a web page or Web Audio node | faustwasm, faust-web-component, or a web export of the Faust IDE | Node.js or a browser |

Never run a command that installs SDKs, sends code to a remote service or overwrites files without
the user's agreement.

## faust2xxx scripts

They come with a Faust installation (`faust2juce`, `faust2clap`, `faust2lv2`, `faust2vcvrack`,
`faust2max6`, `faust2supercollider`, `faust2daisy`, `faust2teensy`, `faust2esp32`, `faust2bela`,
`faust2jaqt`, `faust2caqt`, `faust2api`, `faust2wasm`... about a hundred). Each has its options:
read them first, they change between versions.

```sh
ls $(dirname $(which faust))/faust2*      # what this installation has
faust2juce -h                             # options of one script
faust2clap -nvoices 8 synth.dsp           # e.g. a polyphonic CLAP plugin
```

The documentation of every script is on the `faust2[...]` Tools page:
`docs {page: "manual/tools", section: "faust2juce"}` (or the script's name), or
<https://faustdoc.grame.fr/manual/tools/>. Common options: `-double`, `-nvoices N` (polyphony,
with `freq`, `gain`, `gate` controls), `-midi`, `-osc`, `-effect auto`.

## Generated code

```sh
faust -lang cpp -cn MyFilter -o MyFilter.h filter.dsp     # a C++ class
faust -lang c -o filter.c filter.dsp
faust -lang rust -o filter.rs filter.dsp
faust -lang cmajor -o filter.cmajor filter.dsp
faust -double -vec -lv 1 -lang cpp ...                    # precision and vectorization
faust -a minimal.cpp -o app.cpp filter.dsp                # wrap with an architecture file
```

`faust --help` lists the languages of the installed compiler (asc, c, cpp, cmajor, codebox, csharp,
dlang, jsfx, julia, java, llvm, rust, vhdl, wasm... depending on the build). Without a native
Faust, the `generate` tool of faust-mcp gives Cmajor or WebAssembly text code. The options are
described on the Compiler Options page (`docs {page: "manual/options"}`).

To embed the compiler itself in an application (compile at run time), see
`docs {page: "manual/embedding"}`.

## Remote compilation

GRAME's compilation service builds the targets of many platforms without installing their SDKs.
It is used by the Faust IDE (<https://faustide.grame.fr>, Export button) and the Faust Editor, by
the `faustremote` script of the Faust distribution, and through its API (the faustservice project).
It sends the source to the service: ask the user first for anything not meant to be shared.
Details: `docs {page: "manual/remote"}`.

## The web

- **faustwasm** (`@grame/faustwasm` on npm) compiles Faust to WebAssembly in the browser or in
  Node and makes Web Audio nodes, monophonic or polyphonic, or renders offline.
- **faust-web-component** (`@grame/faust-web-component`) embeds `<faust-editor>` (code, controls,
  diagram) or `<faust-widget>` (controls only) in a page.
- **Exports of the Faust IDE**, platform `web`: `wasmjs`, `webaudiowasm`, `pwa` (and their `-poly`
  versions), and WAM 2.0 plugins (`wam2-ts`, `wam2-poly-ts`).

Details: `docs {page: "manual/deploying"}`.

## Before shipping

- Render the program at the target's sample rates and at the extreme settings of its controls:
  no NaN, no clipping (`render`).
- Check the licenses of the library functions it uses (`lib_symbol`): a GPL or AGPL function makes
  the whole product GPL or AGPL.
- Declare the program's metadata (`declare name`, `author`, `version`, `license`): most
  architectures show them.
