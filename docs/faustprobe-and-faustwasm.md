# faust-mcp, @grame/faustprobe and faustwasm

How the measuring tools of faust-mcp are meant to move to `@grame/faustprobe` (the TypeScript
port of the faust-rs probe, in progress), and what faustwasm could add for both.

## Layers

| Layer | Role |
| :--- | :--- |
| `@grame/faustwasm` | compile and run Faust, in the browser and in Node |
| `@grame/faustprobe` | measure a program: render, statistics, sweeps, descriptors, BS.1770 loudness, frequency response, comparisons; library usable in the browser (Faust IDE) and CLI |
| `@grame/faust-mcp` | the agent interface: MCP tools, CLI, library documentation, manual, project setup |

Analysis code stays out of faustwasm, which remains the compile and run base.

## The seam in faust-mcp 0.2

- `src/measure.js` holds every measure, with no dependency: per-channel statistics, spectrum,
  and the frequency response method (transform by direct summation, the three linearity checks,
  tail energy). It mirrors faustprobe's `--freqresp`.
- The `response` tool returns the fields of `faustprobe --freqresp --format json`, in snake_case:
  `hz`, `linearity{homogeneity, time_invariance, superposition, shift, tolerance}`,
  `outputs[]{output, peak, mag_db, phase, tail_energy_fraction}`. On a lowpass rendered at 44.1 kHz
  its frequencies, magnitudes and phases equal those of the Rust faustprobe to the precision
  printed (a unit test checks it).
- `render` keeps its own camelCase statistics for now (`peakDb`, `nonFinite`...).

## What faust-mcp needs from the @grame/faustprobe library

To switch to it without changing the tools:

1. compile once from source and options, with an include folder or virtual files for local
   `.lib` imports; a reusable factory; the compile error returned or thrown as text, not printed;
2. render from a plain spec: sample rate, frames, controls by address or label, scheduled changes
   (`--at`), input as sample arrays (none, impulse, noise, sine, decoded WAV) in the library layer,
   settle frames; per-channel statistics as plain JSON objects;
3. frequency response from a spec (points, fmin, fmax, frames, settle, input channel), returning
   the structure above, and a refusal (property, first frame, usual cause) for a program that is
   not linear and time-invariant;
4. descriptors and loudness (BS.1770 integrated, momentary, short-term, LRA, true peak) as plain
   objects;
5. polyphonic render: notes and chords, number of voices, the `effect` of the instrument;
6. double precision (`-double`), which the port already handles by driving the wasm instance.

Then faust-mcp adds the tools `describe` and `loudness`, and `render` gains `at`, `notes`,
`bargraphs` and the `effect` of instruments.

## Proposals for faustwasm and libfaust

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
