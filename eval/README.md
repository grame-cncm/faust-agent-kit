# Evaluation of the kit

Does the kit help an agent write correct Faust? `run.js` gives Claude Code the same tasks under
several conditions, each in a fresh temporary folder, then checks the program it wrote with
objective measures. The checks are the same whatever the agent used.

| Condition | What the agent has |
| :--- | :--- |
| `bare` | file tools only: it writes the program and cannot run anything |
| `native` | file tools and the native `faust` compiler on the command line (`Bash(faust ...)`) |
| `kit` | `native`, plus what `faust-mcp init` sets up: the `faust` MCP server (this checkout), `AGENTS.md` imported by `CLAUDE.md`, and the three skills |

User settings, user skills and other MCP servers are not loaded (`--setting-sources project`,
`--strict-mcp-config`); web access and the native `faustprobe` are denied. The init event of each
transcript records the tools, skills and servers the agent really had.

## Tasks

[`tasks.js`](tasks.js): each task has a prompt, the file to write, and checks run with the kit's
probe. [`reference/`](reference/) holds one solution per task that passes every check
(`node check.js TASK reference/FILE.dsp`).

| Task | File | Checks |
| :--- | :--- | :--- |
| `lowpass4` | `lowpass.dsp` | 1 in 1 out, control `cutoff`; flat passband, -3 dB at the cutoff, -24 dB an octave above, the control moves the cutoff |
| `peq` | `peak.dsp` | controls `freq`, `gain`, `q`; +6 and -6 dB at the center, unity far from it, flat at gain 0, `freq` moves the center |
| `synth` | `synth.dsp` | 0 in 2 out, `freq` `gain` `gate`; pitch follows `freq` (f0 within 2 %); a polyphonic note is audible, finite, does not clip, and its release ends it |
| `tremolo` | `tremolo.dsp` | `rate`, `depth`; depth 0 is the identity (compared sample by sample), depth 1 gives the expected RMS and a gain reaching 1 |
| `compressor` | `compressor.dsp` | `threshold`, `ratio`, `attack`, `release`; 4:1 above -20 dB brings a full-scale sine to -19..-14.5 dBFS, ratio 1 leaves it, threshold 0 barely touches it |

## Running

```sh
cd packages/faust-mcp && npm install && cd ../..
node eval/run.js --tasks tremolo --conditions native,kit          # a pilot: 2 runs
node eval/run.js --conditions bare,native,kit --reps 3
```

Options: `--tasks a,b`, `--conditions`, `--model` (a full model name, default `claude-sonnet-5-5`; an alias of an old `claude` may name a model the API no longer serves), `--reps N`,
`--budget USD` (cap per run, default 1.5), `--timeout S` (default 900), `--out DIR`. Each run
costs model usage: start with a pilot. The evaluation stops at the first run that `claude` cannot
start (expired login, no credit).

Results go to `eval/runs/NAME/` (ignored by git): per run, the transcript (`transcript.jsonl`),
the files the agent wrote and `check.json`; for the batch, `results.json` and `summary.md`, a
table of checks passed, turns and cost per task and condition.

## Status

**First full run, 2026-12-12** (`claude-sonnet-5-5`, 3 runs per task and condition, 45 runs):
every run passes every check once the `lowpass4` check lets a smoothed cutoff settle
(`recheck.js`).

| Condition | Mean turns | Mean cost (API estimate) | Mean time |
| :--- | ---: | ---: | ---: |
| `bare` | 7.1 | $0.08 | 18 s |
| `native` | 9.7 | $0.14 | 36 s |
| `kit` | 10.2 | $0.12 | 18 s |

With the kit the agent called `render` 47 times, `response` 14, `compile` 13, `lib_symbol` 11.

Two limits make this run a shakedown rather than a result:

- **Isolation was not enforced.** `--allowedTools` only adds permissions: in every condition
  Bash ran whatever the agent asked (`faust` 25 times in `bare`; `c++` and `g++` in `native`).
  `run.js` now passes `--tools` (the built-in tools that exist), `--permission-mode dontAsk` and
  `--permission-prompts none` (a call no rule allows is refused): checked on one run per
  condition.
- **The tasks are too easy** for this model: all three conditions solve all five, so they
  measure cost and time, not correctness. Harder tasks are needed (a reverb with a given decay
  time, an anti-aliased oscillator, a physical model, an instrument whose effect matters, a
  library function to find), and a smaller model is worth a run.

`node eval/recheck.js eval/runs/NAME` checks a finished run again with the current `tasks.js`.
