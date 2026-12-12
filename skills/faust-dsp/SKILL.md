---
name: faust-dsp
description: Write, fix and check Faust DSP programs (.dsp files, the Faust audio language of GRAME) with the Faust tools of this kit instead of from memory - compile to get the exact error and the inputs, outputs and controls, render offline to measure level, NaN, clipping, frequency, decay and loudness (notes and chords for an instrument), check a filter's curve, sweep a control, compare two versions sample by sample, look up library functions (fi., os., re., en., de., ba., ve., pm., ...) for their arguments, signal counts and license, draw block diagrams. Use it whenever Faust code is written or changed - an effect, a synthesizer, a filter, a physical model, a plugin or web audio DSP - or when a .dsp file does not compile, is silent, clips or blows up.
license: LGPL-2.1-or-later
compatibility: Needs Node.js 18 or later, for the faust-mcp tools (MCP server or npx command line); no native Faust install.
metadata:
  author: GRAME-CNCM
  version: "0.3.0"
  homepage: https://faust.grame.fr
---

# Writing Faust with tools

Faust is a functional language: a program is a signal processor built by composing smaller ones,
and the compiler checks how many signals flow between them. Most mistakes of a model writing Faust
are of three kinds: signal counts that do not match, library functions that do not exist or take
their arguments in another order, and programs that compile but sound wrong (silent, clipping,
unstable). The tools below catch all three. Never hand over Faust code that was not compiled.

## The tools

With the `faust` MCP server, call its tools: `compile`, `render`, `response`, `sweep`,
`compare`, `probe`, `diagram`, `generate`, `lib_search`, `lib_symbol`, `lib_modules`, `docs`.
Without it, use the same tools from the shell (JSON on stdout, exit status 1 on failure):

```sh
npx -y @grame/faust-mcp compile prog.dsp
npx -y @grame/faust-mcp render prog.dsp --param freq=220 --param gate=1 --seconds 1
npx -y @grame/faust-mcp render effect.dsp --input noise        # or impulse, sine:1000, in.wav
npx -y @grame/faust-mcp render synth.dsp --nvoices 8 --chord 60,64,67@0..24000 --describe attack,decay:30,lufs
npx -y @grame/faust-mcp render synth.dsp --param gate=1 --at 24000 gate=0   # a change at a frame
npx -y @grame/faust-mcp response eq.dsp --param gain=6 --points 12   # frequency response
npx -y @grame/faust-mcp sweep osc.dsp --sweep freq=110,440,1760 --reduce f0
npx -y @grame/faust-mcp compare new.dsp --other old.dsp --input noise   # same sound?
npx -y @grame/faust-mcp probe prog.dsp -- --check all            # the faustprobe command line
npx -y @grame/faust-mcp lib-search butterworth lowpass
npx -y @grame/faust-mcp lib-symbol fi.lowpass
npx -y @grame/faust-mcp diagram prog.dsp --out prog-svg
npx -y @grame/faust-mcp docs pattern matching                  # the manual
```

`-e 'CODE'` gives a program inline, `-` reads it from stdin. The compiler is the one of the Faust
IDE (WebAssembly), with the same libraries; files next to a `.dsp` (its own `.lib`) can be imported.

## The loop

1. **Look up** every library function you are not sure of with `lib_search` / `lib_symbol`:
   argument order, units (Hz or normalized, seconds or samples), number of input and output
   signals (`io`, measured by the compiler), and license.
2. **Write** the program.
3. **Compile.** Fix every error and compile again. Read the `inputs`, `outputs` and `controls`
   it returns: do they match what you meant?
4. **Render and measure.** Synthesizer: set its controls (`gate=1`, a frequency). Effect: feed
   `noise`, or `impulse` for a filter or a reverb (impulse response). Check each channel:
   - `nonFinite` is 0 (no NaN or Inf), `clipped` is 0 and `peak` is below 1;
   - `rmsDb` is a sensible level, not silence (`peak` 0) nor a constant (`dc` close to `peak`);
   - `dominantHz` and `centroidHz` fit the expected pitch or filter cutoff;
   - `lastAboveMinus60dBSec` fits the expected decay (envelope release, reverb time);
   - `bargraphs` show the last value of each bargraph (a meter, an envelope follower).

   `describe` adds descriptors: `attack`, `decay:30` (seconds to fall 30 dB), `sustain:A..B`,
   `centroid`, `width` (stereo), `lufs`, `lra`, `true-peak` (EBU R 128). `at` changes a control
   at a given time (a note-off: `gate` to 0). A polyphonic instrument plays `notes` or `chords`
   (`"60:100@0..24000"`: MIDI pitch, velocity, on and off frames) with `nvoices`, through its
   own `effect`.
   
   Filter, equalizer, crossover: check the curve with `response` (magnitude in dB, phase) at a
   few settings. It refuses a program that is not linear and time-invariant, and says why. It
   first renders half a second of silence (`settle`) so that smoothed controls reach their
   values: raise it for a slower smoothing.
   A control over its range: `sweep` renders once per value and reduces each output to one
   number (`rms`, `peak`, `f0` for the pitch, `thd`/`sfdr` with `f0` for distortion).
5. **Fix and repeat** until the measures are right. Render the extreme settings of the controls
   too (minimum and maximum of each slider): instability often hides there. After a refactoring
   or an optimization that must not change the sound, `compare` the new program with the old one
   (or two settings, `paramsA`/`paramsB`): it says whether they agree and where they first differ.
   For anything else (probing a sub-expression with `--eval`, `--check block|reset|all`, a dump
   of samples), `probe` runs the faustprobe command line on the program.

## Language essentials

```faust
import("stdfaust.lib");                    // the standard libraries, with their prefixes

freq = hslider("freq [unit:Hz] [scale:log]", 440, 20, 20000, 0.01) : si.smoo;
gain = hslider("gain", 0.5, 0, 1, 0.01) : si.smoo;
process = os.osc(freq) * gain <: _, _;     // mono sine, sent to two outputs
```

| Operator | Meaning | Signals |
| :--- | :--- | :--- |
| `A : B` | sequence | outputs of A = inputs of B |
| `A , B` | parallel | inputs and outputs add up |
| `A <: B` | split | outputs of A are copied to the inputs of B (B's inputs a multiple of A's outputs) |
| `A :> B` | merge | outputs of A are summed into the inputs of B (a multiple of them) |
| `A ~ B` | recursion | outputs of A go back through B, with one sample of delay, to the first inputs of A |

- `_` is the identity (one signal), `!` cuts a signal. `+`, `*`, `-`, `/` are processors with two
  inputs: `*(0.5)` is a gain, `+(1)` an offset, `_ , _ : +` a sum. `/` gives a float: `1/2` is 0.5.
- `x'` is `x` delayed by one sample, `x@n` by `n` samples (`n` may vary, within a bounded maximum).
- Recursion: `+ ~ _` is an integrator (`1 : + ~ _` gives 1, 2, 3, ...); `_ : + ~ *(0.99)` a
  one-pole filter. The delay of `~` is implicit: do not add another `'` unless you need two.
- A definition is a function, not a variable: `f(x) = x * 2;` and `g = *(2);` are the same
  processor. There is no assignment, no loop at run time, no `if`: use `select2(c, x0, x1)`
  (gives `x1` when `c` is 1) or `ba.if(c, then, else)`. Both branches are always computed.
- `with { ... }` holds local definitions; `par(i, N, f(i))`, `seq(i, N, ...)`, `sum(i, N, ...)`
  and `prod(i, N, ...)` repeat a block: `N` must be a constant known at compile time, never a
  slider.
- `ma.SR` is the sample rate, `ma.PI` pi: write every time or frequency constant from them
  (`ma.SR/1000` samples per millisecond), never assume 44100 or 48000.
- Controls: `hslider`, `vslider`, `nentry` (label, init, min, max, step), `button`, `checkbox`;
  `hbargraph` / `vbargraph` show a signal. Two controls with the same label in the same group are
  one control. Group them with `hgroup("name", ...)`, `vgroup`, `tgroup`; label metadata such as
  `[unit:Hz]`, `[scale:log]`, `[midi:ctrl 7]`, `[style:knob]` set units, mapping and MIDI.
- Polyphonic instrument: name its controls `freq`, `gain` and `gate`, add
  `declare options "[midi:on][nvoices:8]";`, and put a shared effect in `effect = ...;`.
- Metadata: `declare name "...";`, `declare author "...";`, `declare license "...";`.

## Common mistakes

- **Signal counts.** `os.osc(440) : fi.lowpass(2)` fails: `fi.lowpass(N, fc)` has two
  parameters before its input. Read the error (it names both sides and their counts), then
  `lib_symbol` for the function.
- **Invented or old functions.** Check every name with `lib_search`. Prefer the documented
  standard functions (`os.osc`, `os.sawtooth`, `fi.lowpass`, `fi.resonlp`, `en.adsr`,
  `re.zita_rev1_stereo`, `de.fdelay`...) to hand-written versions.
- **Arguments in the wrong order or unit.** `en.adsr(at, dt, sl, rt, gate)`: times in seconds,
  sustain level from 0 to 1, gate last. `de.delay(maxN, n)`: the maximum, a constant, comes first.
- **Zipper noise.** Smooth sliders that drive gains, frequencies or delays with `si.smoo`
  (or `si.smooth(ba.tau2pole(t))`).
- **Instability.** A feedback gain of 1 or more, or a filter set at or above Nyquist, gives
  NaN or an ever-growing signal: `render` shows it (`nonFinite`, `peak`). Clamp feedback and
  cutoffs (`min(ma.SR/2.1)`).
- **Too loud.** Summing voices or channels adds levels: scale them, and check `peak` below 1.
- **Wrong channel layout.** An effect for a stereo host has 2 inputs and 2 outputs: `_ <: _, _`
  makes two from one, `_, _ :> _` sums two into one.

## Licenses

Most library functions are under their library's LGPL license with the Faust exception, which
lets you distribute the code generated by the compiler under your own terms; but some functions
carry their own license, including GPL and AGPL
(`lib_symbol` gives `license` and where it comes from). Before using a function in a closed-source
or commercial product, check its license.

## More

- Language questions: the `docs` tool searches the manual (`docs pattern matching`, `docs
  soundfile`); library functions: the `faust-libraries` skill; exporting a plugin, an application
  or firmware: the `faust-export` skill.

- Documentation for agents: <https://faustdoc.grame.fr/llms.txt>, <https://faust.grame.fr/llms.txt>
- Language manual: <https://faustdoc.grame.fr/manual/syntax/>
- Libraries: <https://faustlibraries.grame.fr>
- Try a program in the browser: <https://faustide.grame.fr>
