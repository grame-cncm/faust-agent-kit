// The tools of the kit, described once and used by both the MCP server and the CLI.
// Each tool: name, description, input schema (zod), handler (plain object in, JSON out).

import * as fs from 'fs';
import * as path from 'path';
import { z } from 'zod';
import { compile, render, response, diagram, generate_, versions, mountIncludeDir } from './faust.js';
import { libSearch, libSymbol, libModules } from './libdoc.js';
import { docs } from './docs.js';

const source = {
    code: z.string().optional().describe('Faust source code. Give either code or file.'),
    file: z.string().optional().describe('Path of a .dsp file; the .lib and .dsp files of its folder can be imported.'),
    args: z.string().optional().describe('Extra compiler options, e.g. "-double" or "-ftz 2".')
};

/** Reads the program from code or file; returns {code, name, args} or throws. */
async function program({ code, file, args = '', name }) {
    if (!code && !file) throw new Error('give the Faust program as code or file');
    let n = name;
    let a = args || '';
    if (file) {
        code = fs.readFileSync(file, 'utf8');
        n = n || path.basename(file).replace(/\.dsp$/, '');
        const inc = await mountIncludeDir(path.dirname(path.resolve(file)));
        if (inc) a = `-I ${inc} ${a}`.trim();
    }
    n = (n || 'dsp').replace(/[^A-Za-z0-9_]/g, '_');
    return { code, name: n, args: a };
}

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
            'Compiles and renders a Faust program offline, then measures each output channel: peak and RMS (linear and dB), DC offset, ' +
            'non-finite samples (NaN/Inf), samples above 1, time of the last sample above -60 dB of the peak, dominant frequency and spectral centroid. ' +
            'Controls are set by address or label before rendering. Input signals: none, impulse (impulse response), noise, sine:FREQ, or a .wav path. ' +
            'Optionally writes a 32-bit float WAV file. Use it to check that a program makes the expected sound, is stable and does not clip.',
        input: {
            ...source,
            params: z.record(z.string(), z.number()).optional().describe('Control values, e.g. {"freq": 220, "/synth/gate": 1}.'),
            input: z.string().optional().describe('none (default), impulse, noise, sine:FREQ, or a .wav path.'),
            seconds: z.number().positive().max(60).optional().describe('Duration, default 1.'),
            sampleRate: z.number().int().min(8000).max(384000).optional().describe('Default 48000.'),
            wav: z.string().optional().describe('Path of a WAV file to write.'),
            keepSamples: z.number().int().min(0).max(1024).optional().describe('Return the first N samples of each channel.')
        },
        run: async (p) => render({ ...p, ...(await program(p)) })
    },
    {
        name: 'response',
        title: 'Frequency response of a Faust program',
        description:
            'Frequency response of a linear Faust program (filter, equalizer, delay network, reverb), from its impulse response: ' +
            'magnitude in dB and phase in radians per output at log-spaced frequencies (default 24 from 20 Hz to half the sample rate). ' +
            'It first checks that the program is linear and time-invariant and refuses one that is not (saturation, modulation, ' +
            'envelope, smoothed control still moving: give settle frames for si.smoo). Same method as faustprobe --freqresp. ' +
            'Use it to check a cutoff, a resonance, a slope, an equalizer curve.',
        input: {
            ...source,
            params: z.record(z.string(), z.number()).optional().describe('Control values, e.g. {"fc": 1000}.'),
            points: z.number().int().min(1).max(2000).optional().describe('Number of frequencies, default 24.'),
            fmin: z.number().positive().optional().describe('Lowest frequency, default 20 Hz.'),
            fmax: z.number().positive().optional().describe('Highest frequency, default half the sample rate.'),
            frames: z.number().int().min(16).max(4800000).optional().describe('Length of the impulse response, default one second.'),
            settle: z.number().int().min(0).max(4800000).optional().describe('Frames of silence before the impulse, for smoothed controls.'),
            input: z.number().int().min(0).optional().describe('Input channel that receives the impulse, default 0.'),
            sampleRate: z.number().int().min(8000).max(384000).optional().describe('Default 48000.')
        },
        run: async (p) => response({ ...p, ...(await program(p)) })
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
