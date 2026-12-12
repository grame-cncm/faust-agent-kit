---
name: faust-libraries
description: Find and use the functions of the Faust standard libraries (stdfaust.lib - fi. filters, os. oscillators, de. delays, re. reverbs, en. envelopes, ef. effects, co. compressors, ve. virtual analog, pm. physical models, aa. antialiasing, ho. ambisonics, ba., si., ma. ...) by looking them up with the lib_search and lib_symbol tools instead of recalling them - argument order, units, number of input and output signals measured by the compiler, runnable test code, source, and per-function license (some are GPL or AGPL). Use it whenever Faust code calls a library function, to check a signature or a signal count, to find an example, to answer "is there a function for X in the Faust libraries?", or to check whether a function may go into a commercial or closed-source product.
license: LGPL-2.1-or-later
compatibility: Needs Node.js 18 or later, for the faust-mcp tools (MCP server or npx command line).
metadata:
  author: GRAME-CNCM
  version: "0.3.0"
  homepage: https://faustlibraries.grame.fr
---

# Faust libraries: look the function up, do not recall it

Recalled signatures are the main source of wrong Faust code: argument order, Hz or normalized
frequency, samples or seconds, a parameter that is a signal or a constant. One lookup costs less
than one wrong compile.

The kit ships the documentation of the 1385 documented functions, built from the very `.lib` files
the kit's compiler uses: per function a summary, the usage line, each parameter, notes, a runnable
test snippet, the number of input and output signals measured by the compiler, and the license.

## The tools

MCP tools of the `faust` server, or the same from the shell:

```sh
npx -y @grame/faust-mcp lib-search WORDS [--module fi] [--inputs N] [--outputs N] [--commercial]
npx -y @grame/faust-mcp lib-symbol fi.lowpass        # usage, params, io, license, notes, test code, source
npx -y @grame/faust-mcp lib-modules                  # modules, prefixes, sizes
npx -y @grame/faust-mcp docs WORDS                   # the manual, for language questions
```

Functions are named `fi.lowpass`, `filters.lowpass`, or `lowpass` when the name is unique;
modules `fi`, `filters` or `filters.lib`.

## Workflow

1. **Search with short words**: `butterworth lowpass`, `hard clip`, `fractional delay`, `stereo
   reverb`. The whole query as a phrase ranks first, then the functions that match most words.
   No hit: drop a word, use a stem (`reverb`, `delay`, `osc`), or filter by module. Narrow with
   `--inputs` / `--outputs` (a stereo effect: 2 and 2).
2. **Read `lib_symbol` before writing the call**: the parameter descriptions give units and
   ranges, the notes give the caveats.
3. **Start from the test code**: it compiles. Its imports read `fi = library("filters.lib");`;
   in a program, `import("stdfaust.lib");` gives the same prefixes.
4. **Read the source** (`source` in `lib_symbol`) when the documentation is not enough or seems
   wrong: the definition is the truth. Say so when the two disagree.
5. **Compile and render** what you wrote (the `faust-dsp` skill).

## Rules

1. **Reading `io`.** It counts the signals of the usage call as written, with the parameters
   valued as in the test code. A parameter that is a signal is consumed by the call:
   `hardclip(x) : _` measures `0->1` because `x` is supplied, yet `_ : aa.hardclip : _` is a block
   with one input and one output (partial application). Counts that depend on a parameter
   (`ho.encoder(N, x, a)` has `2*N+1` outputs) hold only for the test value: the usage line gives
   the rule. `measured: false` means the count was guessed from the usage text: check it by
   compiling.
2. **Licenses.** Most functions fall under their library's license (LGPL with the Faust
   exception, which lets the generated code be distributed under any terms), but some carry their
   own: STK-4.3, MIT, Apache, and GPL-3.0 or AGPL-3.0 for a few. Do not put a GPL or AGPL function
   in code meant for a closed-source or commercial product without telling the user.
   `--commercial` drops them: a practical filter, not a legal opinion.
3. **Family names with brackets**, such as `de.fdelay[N]` or `de.fdelay[N]a`, document a family
   (`fdelay1`, `fdelay2`, ...): read the source for the real names.
4. **Demos and interface wrappers.** `dm.*_demo`, `*_ui` and `*_ui_MIDI` functions build their own
   sliders: fine to try a sound, but use the underlying function for anything controlled from
   outside.
5. **Which libraries.** The documentation describes the libraries of the kit's compiler (the
   same as the Faust IDE); `compile` lists the versions a program used. A native `faust` may ship
   other versions: when a function seems missing or different there, compare the versions.

## More

- Library reference: <https://faustlibraries.grame.fr>, and for agents
  <https://faustlibraries.grame.fr/llms.txt>
- Contributing a function (documentation format, tests): <https://faustlibraries.grame.fr/contributing/>
