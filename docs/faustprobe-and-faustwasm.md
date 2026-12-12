# faust-mcp, @grame/faustprobe and faustwasm

How the measuring tools of faust-mcp run on `@grame/faustprobe` (the TypeScript port of the
faust-rs probe), and what faustwasm could add for both.

## Layers

| Layer | Role |
| :--- | :--- |
| `@grame/faustwasm` | compile and run Faust, in the browser and in Node |
| `@grame/faustprobe` | measure a program: render, statistics, sweeps, descriptors, BS.1770 loudness, frequency response, comparisons; library usable in the browser (Faust IDE) and CLI |
| `@grame/faust-mcp` | the agent interface: MCP tools, CLI, library documentation, manual, project setup |

Analysis code stays out of faustwasm, which remains the compile and run base.

## The seam in faust-mcp 0.## faust-mcp 0.3 on @grame/faustprobe

Since 0.3 every measuring tool of faust-mcp runs the probe (`src/probe.js`):

- one `ProbeCompiler`, built on the `FaustCompiler` that faust-mcp already loaded, so libfaust is
  instantiated once;
- each tool builds a faustprobe command line and runs it in memory with `runInMemory`: the program
  is `src/NAME.dsp`, the `.lib` and `.dsp` files of its folder sit beside it, an input `.wav` and a
  second program are extra files; the probe's JSON output (`--format json`) is the result;
- `render` adds to the probe's statistics what the probe does not give per channel: levels in dB,
  clipped samples, the end of the sound, dominant frequency and spectral centroid
  (`src/measure.js`, computed on the WAV the probe writes in memory);
- `response` is `--freqresp`, its refusal parsed into `property`, `frame`, `output` and
  `usualCause`; `sweep` is `--sweep`/`--points` with `--reduce`; `compare` is `--compare` with
  `--set-a`/`--set-b`; `probe` passes any argument list.

So `render` gained scheduled changes (`at`), notes, chords and the `effect` of a polyphonic
instrument, bargraphs, descriptors and BS.1770 loudness; the frequency response of faust-mcp is
now the probe's own code instead of a copy of its method.

The dependency is `"@grame/faustprobe": "file:../../../faustprobe"`, a sibling checkout: the
package cannot be published before `@grame/faustprobe` is.

Correction to an earlier note: `ondemand`, `upsampling` and `downsampling` are extensions of the
faust-rs language, absent from libfaust; that is why faustdoc does not document `ondemand`.

and libfaust

Found while building faust-mcp:

1. **More backends in the WebAssembly libfaust.** The libfaust of faustwasm 0.23.3 has only the
   Cmajor and WebAssembly backends: `-lang cpp`, `c`, `rust`, `jsfx`, `codebox`, `julia`,
   `csharp`, `dlang`, `java`, `interp`, `llvm`, `vhdl` and `sdf3` answer "backend is not built".
   With at least C++, C and Rust, an agent (or the Faust IDE) could generate code for any project
   with no native install; a separate, larger build would keep the default package small.
2. **Error message**: `-lang jsfx` answers "-lang temp not supported since JSFX backend is not
   built": the message names `temp` instead of `jsfx`.
3. **An `exports` field** in `package.json` with an `import` condition: Node resolves
   `@grame/faustwasm` to the CommonJS build (`main`), whose named exports ESM code cannot import;
   faust-mcp imports `@grame/faustwasm/dist/esm/index.js`.
4. **Exception catching in libfaust-wasm**: a compile error prints
   "Aborted(Assertion failed: Exception thrown, but exception catching is not enabled...)" on
   stderr before faustwasm reports the error; faust-mcp filters the line out.
5. **Offline rendering primitives**, for faustprobe and faust-mcp alike: reading bargraphs during
   an offline render, changing a control at a given frame, an offline polyphonic processor with
   its effect, and compile errors as structured data (the diagnostics of `--error-format json` in
   faust-rs).

## Found in the Rust faustprobe

`faustprobe lp.dsp --freqresp 4 -n 4800 --format json` (lp.dsp a 2nd-order Butterworth lowpass)
gives `"tail_energy_fraction": 1`, while the text output of the same run, and faust-mcp, give
about 1.9e-86: the JSON field looks wrong.
