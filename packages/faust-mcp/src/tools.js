// The tools of the kit, described once and used by both the MCP server and the CLI.
// Each tool: name, description, input schema (zod), handler (plain object in, JSON out).

import * as fs from 'fs';
import * as path from 'path';
import { z } from 'zod';
import { compile, diagram, generate_, versions, mountIncludeDir } from './faust.js';
import { render, response, sweep, compare, probe } from './probe.js';
import { libSearch, libSymbol, libModules } from './libdoc.js';
import { docs } from './docs.js';

const source = {
    code: z.string().optional().describe('Faust source code. Give either code or file.'),
    file: z.string().optional().describe('Path of a .dsp file; the .lib and .dsp files of its folder can be imported.'),
    args: z.string().optional().describe('Extra compiler options, e.g. "-double" or "-ftz 2".')
};

/**
 * Reads the program from code or file; returns {code, name, args, dir} or throws. A file's
 * folder is mounted in the compiler's file system (-I), for its .lib and .dsp neighbours.
 */
async function program({ code, file, args = '', name }) {
    if (!code && !file) throw new Error('give the Faust program as code or file');
    let n = name;
    let a = args || '';
    let dir = null;
    if (file) {
        code = fs.readFileSync(file, 'utf8');
        n = n || path.basename(file).replace(/\.dsp$/, '');
        dir = path.dirname(path.resolve(file));
        const inc = await mountIncludeDir(dir);
        if (inc) a = `-I ${inc} ${a}`.trim();
    }
    n = (n || 'dsp').replace(/[^A-Za-z0-9_]/g, '_');
    return { code, name: n, args: a, dir };
}

/** The rendering options shared by render, sweep and compare. */
const rendering = {
    params: z.record(z.string(), z.number()).optional().describe('Control values before rendering, by path or trailing fragment, e.g. {"freq": 220, "/synth/gate": 1}.'),
    input: z.string().optional().describe('Input signal: none (default), impulse, impulse:CH, noise (white, full scale), noise:SEED, dc, sine:HZ (full scale), or a .wav path.'),
    seconds: z.number().positive().max(120).optional().describe('Duration, default 1.'),
    frames: z.number().int().positive().max(10000000).optional().describe('Duration in frames, instead of seconds.'),
    sampleRate: z.number().int().min(8000).max(384000).optional().describe('Default 48000.'),
    skip: z.number().int().min(0).optional().describe('Frames excluded from the measures, at the start.'),
    double: z.boolean().optional().describe('Compute in double precision (default single, as most targets).')
};

export const tools = [
    {
        name: 'compile',
        title: 'Compile a Faust program',
        description:
            'Compiles a Faust DSP program with the Faust compiler (WebAssembly, same libraries as the Faust IDE). ' +
            'On success: number of inputs and outputs, controls (address, kind, init, min, max, step), program metadata, versions of the libraries used. ' +
            'On failure: the exact compiler error, with its line when the compiler gives one. Use it after every edit of Faust code.',
        input: { ...source },
        run: async (p) => compile(await program(p))
    },
    {
        name: 'render',
        title: 'Render and measure a Faust program',
        description:
            'Compiles and renders a Faust program offline (faustprobe), then measures each output: peak and RMS (linear and dB), DC, ' +
            'non-finite samples (NaN/Inf) and the first one, samples above 1, subnormals, the end of the sound (last sample above -60 dB ' +
            'of the peak), dominant frequency and spectral centroid; the bargraphs; and on request descriptors: loudness, attack, ' +
            'decay[:DB], sustain:A..B, centroid, width, lufs, lufs-momentary, lufs-short, lra, sample-peak, true-peak (BS.1770). ' +
            'Controls are set before rendering and can change at exact times (at). A polyphonic instrument (freq, gain, gate controls) ' +
            'plays notes and chords with nvoices, through its own effect. Optionally writes a float WAV file. ' +
            'Use it to check that a program makes the expected sound, is stable and does not clip.',
        input: {
            ...source,
            ...rendering,
            at: z.array(z.object({
                param: z.string(),
                value: z.number(),
                time: z.number().min(0).optional().describe('Seconds.'),
                frame: z.number().int().min(0).optional()
            })).optional().describe('Control changes during the render, e.g. [{"param": "gate", "value": 0, "time": 0.5}].'),
            nvoices: z.number().int().min(1).max(64).optional().describe('Render as a polyphonic instrument with N voices.'),
            notes: z.array(z.string()).optional().describe('Notes "PITCH[:VEL]@ON[..OFF]" in frames, e.g. "60:100@0..24000" (MIDI pitch, velocity 0-127); needs nvoices.'),
            chords: z.array(z.string()).optional().describe('Chords "P1,P2,...[:VEL]@ON[..OFF]", e.g. "60,64,67@0..48000"; needs nvoices.'),
            describe: z.array(z.string()).optional().describe('Descriptors, e.g. ["lufs", "true-peak", "attack", "decay:30"].'),
            wav: z.string().optional().describe('Path of a WAV file to write.'),
            keepSamples: z.number().int().min(0).max(1024).optional().describe('Return the first N samples of each channel.')
        },
        run: async (p) => render({ ...p, ...(await program(p)) })
    },
    {
        name: 'response',
        title: 'Frequency response of a Faust program',
        description:
            'Frequency response of a linear Faust program (filter, equalizer, delay network, reverb), from its impulse response ' +
            '(faustprobe --freqresp): magnitude in dB and phase in radians per output at log-spaced frequencies (default 24 from ' +
            '20 Hz to half the sample rate). It first checks that the program is linear and time-invariant and refuses one that is ' +
            'not, saying which property breaks, where, and the usual cause (saturation, modulation, envelope, a smoothed control ' +
            'still moving: raise settle). Use it to check a cutoff, a resonance, a slope, an equalizer curve.',
        input: {
            ...source,
            params: z.record(z.string(), z.number()).optional().describe('Control values, e.g. {"fc": 1000}.'),
            points: z.number().int().min(1).max(2000).optional().describe('Number of frequencies, default 24.'),
            fmin: z.number().positive().optional().describe('Lowest frequency, default 20 Hz.'),
            fmax: z.number().positive().optional().describe('Highest frequency, default half the sample rate.'),
            frames: z.number().int().min(16).max(4800000).optional().describe('Length of the impulse response, default one second.'),
            settle: z.number().int().min(0).max(4800000).optional().describe('Frames of silence before the impulse, for smoothed controls to reach their values; default half a second, 0 for none.'),
            input: z.number().int().min(0).optional().describe('Input channel that receives the impulse (default: all inputs).'),
            sampleRate: z.number().int().min(8000).max(384000).optional().describe('Default 48000.'),
            double: z.boolean().optional().describe('Double precision (tolerance 1e-9 instead of 1e-4).')
        },
        run: async (p) => response({ ...p, ...(await program(p)) })
    },
    {
        name: 'sweep',
        title: 'Sweep the controls of a Faust program',
        description:
            'Renders a Faust program once per point of a sweep (every combination of the given control values) and reduces each ' +
            'output to one number: rms (default), peak, energy, dc, f0 (fundamental frequency), sfdr or thd (with f0, the fundamental). ' +
            'Use it to check a control over its range: pitch tracking of a frequency control, gain law, distortion against drive, ' +
            'stability at the extreme settings.',
        input: {
            ...source,
            ...rendering,
            sweep: z.record(z.string(), z.array(z.number())).optional().describe('Values per control, e.g. {"freq": [110, 220, 440], "gain": [0.5, 1]}.'),
            points: z.string().optional().describe('Instead of sweep: CSV text, a header of control paths then one point per line.'),
            reduce: z.enum(['rms', 'peak', 'energy', 'dc', 'f0', 'sfdr', 'thd']).optional(),
            f0: z.number().positive().optional().describe('Fundamental of sfdr and thd, in Hz.')
        },
        run: async (p) => sweep({ ...p, ...(await program(p)) })
    },
    {
        name: 'compare',
        title: 'Compare two Faust programs',
        description:
            'Renders two Faust programs (or one program with two settings, paramsA and paramsB) with the same input and window, and ' +
            'compares them sample by sample: whether they agree within the tolerance (default: bit equality), the largest absolute ' +
            'and relative differences per output, and the first frame beyond the tolerance. Use it after a refactoring or an ' +
            'optimization that must not change the sound, or to compare a program with a reference version.',
        input: {
            ...source,
            ...rendering,
            otherCode: z.string().optional().describe('The second program, as code.'),
            otherFile: z.string().optional().describe('The second program, as a .dsp path.'),
            paramsA: z.record(z.string(), z.number()).optional().describe('Controls of the first program only.'),
            paramsB: z.record(z.string(), z.number()).optional().describe('Controls of the second program only.'),
            tolerance: z.number().min(0).optional().describe('Accepted absolute difference.'),
            relTolerance: z.number().min(0).optional().describe('Accepted difference relative to the peak.')
        },
        run: async (p) => {
            const a = await program(p);
            const b = p.otherCode || p.otherFile ? await program({ code: p.otherCode, file: p.otherFile, name: p.otherFile ? undefined : 'other' }) : null;
            return compare({ ...p, ...a }, b);
        }
    },
    {
        name: 'probe',
        title: 'Run faustprobe',
        description:
            'Runs the faustprobe command line (the offline probe of Faust programs, ported from faust-rs) on a program, for what the ' +
            'other tools do not cover: --eval EXPR (probe a sub-expression of the program), --check block|reset|width|determinism|all, ' +
            '--list-params, --fail-above, per-frame dumps (--format csv, --every N), --ref FILE, --protocol impulse-test... ' +
            'The program is src/NAME.dsp (write $DSP to place it among the args); files it writes (--out, --svg) go to outDir.',
        input: {
            ...source,
            args: z.array(z.string()).describe('Arguments, e.g. ["--check", "all", "-n", "4800"] or ["--eval", "fi.lowpass(2, 1000)", "--freqresp", "8"].'),
            outDir: z.string().optional().describe('Folder for the files the probe writes.')
        },
        run: async (p) => {
            const prog = await program({ code: p.code, file: p.file, name: p.name });
            return probe({ ...prog, args: p.args, outDir: p.outDir });
        }
    },
    {
        name: 'diagram',
        title: 'Draw the block diagram of a Faust program',
        description:
            'Writes the block diagrams of a Faust program as SVG files into a folder (process.svg is the top level, ' +
            'the others are linked sub-diagrams). Returns the folder and the file names.',
        input: {
            ...source,
            outDir: z.string().optional().describe('Folder for the SVG files, default <name>-svg.')
        },
        run: async (p) => diagram({ ...p, ...(await program(p)) })
    },
    {
        name: 'generate',
        title: 'Generate code from a Faust program',
        description:
            'Generates the code of a Faust program with a backend of the WebAssembly compiler: cmajor (a Cmajor processor) or ' +
            'wast (WebAssembly text). Other languages (C++, C, Rust, JSFX, LLVM...) need a native faust (faust -lang LANG) ' +
            'or a faust2xxx script: see the faust-export skill.',
        input: {
            ...source,
            lang: z.enum(['cmajor', 'wast']).optional().describe('Default cmajor.'),
            outFile: z.string().optional().describe('Write the code to this file instead of returning it.')
        },
        run: async (p) => generate_({ ...p, ...(await program(p)) })
    },
    {
        name: 'lib_search',
        title: 'Search the Faust libraries',
        description:
            'Searches the documented functions of the Faust standard libraries (stdfaust.lib: fi., os., re., en., ba., de., ef., ve., pm., ...) ' +
            'by words, optionally filtered by module and by number of input and output signals (measured by the compiler). ' +
            'Returns name, usage, io, summary and license. Use it instead of guessing a function name or its arguments.',
        input: {
            query: z.string().describe('Words, e.g. "butterworth lowpass", "stereo reverb", "adsr".'),
            module: z.string().optional().describe('Prefix or file, e.g. "fi" or "filters.lib".'),
            inputs: z.number().int().min(0).optional(),
            outputs: z.number().int().min(0).optional(),
            commercial: z.boolean().optional().describe('Drop the functions under a GPL or AGPL license of their own (a heuristic, not legal advice).'),
            limit: z.number().int().min(1).max(100).optional()
        },
        run: async (p) => libSearch(p)
    },
    {
        name: 'lib_symbol',
        title: 'Documentation of a Faust library function',
        description:
            'Full documentation of one function of the Faust libraries: usage, parameters, input and output signals, license ' +
            '(some functions are GPL or AGPL), notes, references, runnable test code, and its source code in the library used by the compiler.',
        input: {
            name: z.string().describe('Qualified name such as "fi.lowpass" or "re.jpverb", or a bare name if unique.'),
            source: z.boolean().optional().describe('Include the source code, default true.')
        },
        run: async (p) => libSymbol(p)
    },
    {
        name: 'lib_modules',
        title: 'List the Faust library modules',
        description: 'Lists the modules of the Faust libraries with their prefix (fi, os, re...), number of documented functions and declared license.',
        input: {},
        run: async () => ({ modules: libModules() })
    },
    {
        name: 'docs',
        title: 'Faust documentation',
        description:
            'The Faust documentation in Markdown, from the llms.txt files of faustdoc.grame.fr (manual, tutorials, examples) and ' +
            'faust.grame.fr (project, tools, community). With query: the best matching sections, with an excerpt. With page ' +
            '(a URL, or a faustdoc path such as "manual/syntax"): the page, or one section of it, an outline first when long. ' +
            'With neither: the list of pages. Use it for language features, compiler options, architectures and faust2xxx targets; ' +
            'use lib_search and lib_symbol for library functions.',
        input: {
            query: z.string().optional().describe('Words, e.g. "pattern matching", "soundfile", "faust2juce".'),
            page: z.string().optional().describe('A page URL or faustdoc path, e.g. "manual/syntax".'),
            section: z.string().optional().describe('A heading of the page, e.g. "Recursive Composition".'),
            site: z.enum(['faustdoc', 'faust', 'all']).optional().describe('Where to search or list, default faustdoc.'),
            limit: z.number().int().min(1).max(20).optional(),
            maxChars: z.number().int().min(1000).max(200000).optional().describe('Longest text returned, default 30000.')
        },
        run: async (p) => docs(p)
    },
    {
        name: 'version',
        title: 'Versions',
        description: 'Versions of the Faust compiler, of faustwasm and of this kit.',
        input: {},
        run: async () => versions()
    }
];
