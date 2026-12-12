// Core of the Faust agent kit: compile, render and measure, draw, on faustwasm.
// Shared by the MCP server (server.js) and the command line (cli.js). Every function
// takes plain objects and returns plain JSON-serializable objects.

import * as fs from 'fs';
import * as path from 'path';
import { createRequire } from 'module';
import {
    instantiateFaustModuleFromFile,
    LibFaust,
    FaustCompiler,
    FaustMonoDspGenerator,
    FaustSvgDiagrams,
    WavDecoder,
    WavEncoder
} from '@grame/faustwasm/dist/esm/index.js';
import {
    measure, r, logGrid, transform, tailEnergyFraction, RINGING, shiftFor, CHECKS, expectedFor, USUAL_CAUSE
} from './measure.js';

export { measure };

const require = createRequire(import.meta.url);
const FAUSTWASM_DIR = path.dirname(require.resolve('@grame/faustwasm/package.json'));

let modulePromise = null;
let compilerPromise = null;

// libfaust is built without C++ exception catching: on a compile error, emscripten prints
// an "Aborted(Assertion failed: Exception thrown...)" line before faustwasm reports the
// error. It is noise for an agent: drop that line, and nothing else.
for (const k of ['error', 'warn']) {
    const orig = console[k].bind(console);
    console[k] = (...a) => {
        if (typeof a[0] === 'string' && a[0].startsWith('Aborted(Assertion failed: Exception thrown')) return;
        orig(...a);
    };
}

/** The libfaust WebAssembly module (its virtual file system holds the libraries). */
export function getModule() {
    if (!modulePromise) {
        modulePromise = instantiateFaustModuleFromFile(path.join(FAUSTWASM_DIR, 'libfaust-wasm/libfaust-wasm.js'));
    }
    return modulePromise;
}

/** The libfaust compiler, loaded once (about 30 ms). */
export function getCompiler() {
    if (!compilerPromise) compilerPromise = getModule().then((mod) => new FaustCompiler(new LibFaust(mod)));
    return compilerPromise;
}

const mounted = new Map();

/**
 * Copies the .lib and .dsp files of a host folder into the compiler's virtual file system,
 * so that a program can import its neighbours; returns the virtual folder for -I.
 */
export async function mountIncludeDir(dir) {
    const files = fs.readdirSync(dir).filter((f) => /\.(lib|dsp)$/.test(f) && fs.statSync(path.join(dir, f)).size < 4e6);
    if (!files.length) return null;
    const mod = await getModule();
    if (!mounted.has(dir)) {
        const v = `/work/${mounted.size}`;
        mod.FS.mkdirTree(v);
        mounted.set(dir, v);
    }
    const v = mounted.get(dir);
    for (const f of files) mod.FS.writeFile(`${v}/${f}`, fs.readFileSync(path.join(dir, f)));
    return v;
}

/** Text of a library file as the compiler sees it (/usr/share/faust/<file>). */
export async function readLibrary(file) {
    const mod = await getModule();
    return new TextDecoder().decode(mod.FS.readFile(`/usr/share/faust/${path.basename(file)}`));
}

/** Faust compiler and faustwasm versions. */
export async function versions() {
    const compiler = await getCompiler();
    return {
        faust: compiler.version(),
        faustwasm: require('@grame/faustwasm/package.json').version,
        kit: require('../package.json').version
    };
}

function cleanError(e) {
    const msg = String((e && e.message) || e);
    return msg.replace(/\s+$/, '');
}

/** The error without the expanded definitions that follow "Here" (often very long). */
function shortError(msg) {
    const cut = msg.search(/\n\s*\nHere\s/);
    return (cut > 0 ? msg.slice(0, cut) : msg).trim();
}

function failure(e) {
    const error = cleanError(e);
    const short = shortError(error);
    const res = { ok: false, error: short };
    const line = short.match(/(?:^|\s)(?:[^\s:]+\.dsp|\w+) ?: ?(\d+) ?:/);
    if (line) res.line = Number(line[1]);
    if (short !== error) res.details = error.slice(short.length).trim();
    return res;
}

/** Flattens the UI tree into the list of controls, with address, kind and range. */
export function controlsOf(ui) {
    const out = [];
    const walk = (items) => {
        for (const it of items || []) {
            if (it.items) walk(it.items);
            else if (it.address) {
                const c = { kind: it.type, label: it.label, address: it.address };
                for (const k of ['init', 'min', 'max', 'step']) if (it[k] !== undefined) c[k] = it[k];
                if (it.meta && it.meta.length) c.meta = Object.assign({}, ...it.meta);
                out.push(c);
            }
        }
    };
    walk(ui);
    return out;
}

async function generate(code, name, args) {
    const compiler = await getCompiler();
    const gen = new FaustMonoDspGenerator();
    await gen.compile(compiler, name, code, args || '');
    const meta = gen.getMeta();
    return { gen, meta: typeof meta === 'string' ? JSON.parse(meta) : meta };
}

/**
 * Compiles a Faust program.
 * @returns {{ok: true, name, inputs, outputs, controls, metadata, libraries} | {ok: false, error}}
 */
export async function compile({ code, name = 'dsp', args = '' }) {
    try {
        const { meta } = await generate(code, name, args);
        const all = Object.assign({}, ...(meta.meta || []));
        const metadata = {}, libraries = {};
        for (const [k, v] of Object.entries(all)) {
            const m = k.match(/^([\w.-]+\.lib)\/version$/);
            if (m) libraries[m[1]] = v;
            else if (!k.includes('/') && k !== 'compile_options' && k !== 'filename') metadata[k] = v;
        }
        return {
            ok: true,
            name: meta.name,
            inputs: meta.inputs,
            outputs: meta.outputs,
            controls: controlsOf(meta.ui),
            metadata,
            libraries
        };
    } catch (e) {
        return failure(e);
    }
}

// ------------------------------------------------------------------ signals

function makeInput(spec, nChannels, n, sampleRate) {
    if (!nChannels) return undefined;
    const kind = String(spec || 'none');
    let ch;
    if (kind === 'none' || kind === 'silence') {
        ch = new Float32Array(n);
    } else if (kind === 'impulse') {
        ch = new Float32Array(n);
        ch[0] = 1;
    } else if (kind === 'noise') {
        ch = new Float32Array(n);
        let s = 22222; // deterministic white noise, amplitude 0.5
        for (let i = 0; i < n; i++) {
            s = (s * 1103515245 + 12345) >>> 0;
            ch[i] = (s / 4294967296 - 0.5);
        }
    } else if (kind.startsWith('sine:')) {
        const f = parseFloat(kind.slice(5));
        ch = new Float32Array(n);
        for (let i = 0; i < n; i++) ch[i] = 0.5 * Math.sin((2 * Math.PI * f * i) / sampleRate);
    } else if (kind.startsWith('wav:') || kind.endsWith('.wav')) {
        const file = kind.startsWith('wav:') ? kind.slice(4) : kind;
        const buf = fs.readFileSync(file);
        const data = WavDecoder.decode(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)).channelData;
        return Array.from({ length: nChannels }, (_, c) => {
            const src = data[Math.min(c, data.length - 1)];
            const out = new Float32Array(n);
            out.set(src.subarray(0, n));
            return out;
        });
    } else {
        throw new Error(`unknown input "${kind}": use none, impulse, noise, sine:FREQ or a .wav path`);
    }
    return Array.from({ length: nChannels }, () => ch.slice());
}

function resolveParams(controls, params) {
    const set = [], unknown = [];
    for (const [key, value] of Object.entries(params || {})) {
        const c = controls.find((c) => c.address === key)
            || controls.find((c) => c.address.endsWith('/' + key))
            || controls.find((c) => c.label === key);
        if (c) set.push({ address: c.address, value: Number(value) });
        else unknown.push(key);
    }
    return { set, unknown };
}

/**
 * Compiles and renders a program offline, then measures each output channel.
 * params: {address-or-label: value}; input: none, impulse, noise, sine:FREQ, or a .wav path.
 */
export async function render({
    code, name = 'dsp', args = '', sampleRate = 48000, seconds = 1, bufferSize = 256,
    params = {}, input = 'none', wav = null, keepSamples = 0
}) {
    let gen, meta;
    try {
        ({ gen, meta } = await generate(code, name, args));
    } catch (e) {
        return failure(e);
    }
    const controls = controlsOf(meta.ui);
    const { set, unknown } = resolveParams(controls, params);
    if (unknown.length) {
        return { ok: false, error: `unknown control(s): ${unknown.join(', ')}`, controls: controls.map((c) => c.address) };
    }
    const n = Math.max(1, Math.round(seconds * sampleRate));
    const proc = await gen.createOfflineProcessor(sampleRate, bufferSize);
    if (!proc) return { ok: false, error: 'the offline processor could not be created' };
    for (const p of set) proc.setParamValue(p.address, p.value);
    let inputs;
    try {
        inputs = makeInput(input, meta.inputs, n, sampleRate);
    } catch (e) {
        return { ok: false, error: cleanError(e) };
    }
    const out = proc.render(inputs, n);
    const result = {
        ok: true, name: meta.name, inputs: meta.inputs, outputs: meta.outputs,
        sampleRate, seconds: n / sampleRate, input: meta.inputs ? input : 'none (no inputs)',
        params: set, channels: out.map((ch) => measure(ch, sampleRate, { fromStart: meta.inputs > 0 && input === 'impulse' }))
    };
    if (keepSamples > 0) result.firstSamples = out.map((ch) => Array.from(ch.subarray(0, keepSamples), (v) => r(v, 7)));
    if (wav) {
        const buffer = WavEncoder.encode(out, { sampleRate, float: true });
        fs.mkdirSync(path.dirname(path.resolve(wav)), { recursive: true });
        fs.writeFileSync(wav, new Uint8Array(buffer));
        result.wav = path.resolve(wav);
    }
    return result;
}

/** Renders n frames with a fresh instance: controls set, then the given input channels. */
async function renderFresh(gen, sampleRate, bufferSize, set, inputs, n) {
    const proc = await gen.createOfflineProcessor(sampleRate, bufferSize);
    if (!proc) throw new Error('the offline processor could not be created');
    for (const p of set) proc.setParamValue(p.address, p.value);
    return proc.render(inputs, n);
}

/**
 * Frequency response of a linear program, from its impulse response, the way faustprobe's
 * --freqresp computes it: points log-spaced frequencies from fmin to fmax (default 20 Hz to
 * half the sample rate), magnitude in dB and phase in radians per output. Three more renders
 * first check that the program is linear and time-invariant; one that is not is refused with
 * the first frame where the property breaks. settle: frames of silence before the impulse,
 * for smoothed controls to reach their values.
 */
export async function response({
    code, name = 'dsp', args = '', sampleRate = 48000, frames, points = 24, fmin = 20, fmax,
    params = {}, settle = 0, input = 0, tolerance, bufferSize = 256
}) {
    let gen, meta;
    try {
        ({ gen, meta } = await generate(code, name, args));
    } catch (e) {
        return failure(e);
    }
    if (!meta.inputs) return { ok: false, error: 'the program has no input: a frequency response needs one (render it instead)' };
    if (input < 0 || input >= meta.inputs) return { ok: false, error: `input ${input} out of range: the program has ${meta.inputs}` };
    const controls = controlsOf(meta.ui);
    const { set, unknown } = resolveParams(controls, params);
    if (unknown.length) return { ok: false, error: `unknown control(s): ${unknown.join(', ')}`, controls: controls.map((c) => c.address) };
    const n = Math.max(16, Math.round(frames || sampleRate));
    const top = fmax || sampleRate / 2;
    const tol = tolerance ?? (/(^|\s)-double(\s|$)/.test(args) ? 1e-9 : 1e-4);
    const shift = shiftFor(n);
    const excite = async (taps) => {
        const total = settle + n;
        const inputs = Array.from({ length: meta.inputs }, () => new Float32Array(total));
        for (const [at, amp] of taps) inputs[input][settle + at] = amp;
        const out = await renderFresh(gen, sampleRate, bufferSize, set, inputs, total);
        return out.map((ch) => Float64Array.from(ch.subarray(settle)));
    };
    const h = await excite([[0, 1]]);
    let peak = 0;
    for (const ch of h) for (const v of ch) peak = Math.max(peak, Math.abs(v));
    const linearity = { shift, tolerance: tol };
    for (const check of Object.keys(CHECKS)) {
        const got = await excite(CHECKS[check](shift));
        let worst = 0, at = -1, out = -1;
        got.forEach((ch, o) => {
            const want = expectedFor(check, h[o], shift);
            for (let k = 0; k < ch.length; k++) {
                const d = Math.abs(ch[k] - want[k]) / (peak || 1);
                if (!(d <= worst)) { worst = d; if (at < 0 && d > tol) { at = k; out = o; } }
            }
        });
        linearity[check] = Number.isFinite(worst) ? worst : null;
        if (at >= 0 || !Number.isFinite(worst)) {
            return {
                ok: false,
                error: `not linear and time-invariant (${check.replace('_', ' ')}), from frame ${at} on output ${out}: an impulse response has no transfer function to give`,
                property: check, frame: at, output: out, usualCause: USUAL_CAUSE[check], linearity
            };
        }
    }
    const hz = logGrid(points, fmin, top);
    const outputs = h.map((ch, o) => {
        const mag_db = [], phase = [];
        for (const f of hz) {
            const [re, im] = transform(ch, (2 * Math.PI * f) / sampleRate);
            const m = Math.hypot(re, im);
            mag_db.push(m > 0 ? r(20 * Math.log10(m), 4) : null);
            phase.push(r(Math.atan2(im, re), 5));
        }
        let pk = 0;
        for (const v of ch) pk = Math.max(pk, Math.abs(v));
        const tail = tailEnergyFraction(ch);
        return { output: o, peak: r(pk), mag_db, phase, tail_energy_fraction: tail, ringing: tail !== null && tail > RINGING };
    });
    return {
        ok: true, name: meta.name, sampleRate, frames: n, settle, input, params: set,
        hz, linearity, outputs,
        note: outputs.some((o) => o.ringing) ? 'still ringing at the end of the window: raise frames' : undefined
    };
}

/** Backends compiled into the libfaust of faustwasm (the others need a native faust). */
export const GENERATE_LANGS = { cmajor: '.cmajor', wast: '.wast' };

/**
 * Generates the code of a program for a backend of the WebAssembly libfaust (cmajor, wast),
 * returned as text and written to outFile when given.
 */
export async function generate_({ code, name = 'dsp', args = '', lang = 'cmajor', outFile }) {
    if (!GENERATE_LANGS[lang]) {
        return {
            ok: false,
            error: `-lang ${lang} is not built into the WebAssembly compiler of faustwasm (available: ${Object.keys(GENERATE_LANGS).join(', ')}); use a native faust (faust -lang ${lang}) or the remote compilation service`
        };
    }
    const compiler = await getCompiler();
    const mod = await getModule();
    const tmp = `/gen-${process.pid}-${Date.now()}${GENERATE_LANGS[lang]}`;
    try {
        if (!compiler.generateAuxFiles(name, code, `-lang ${lang} -o ${tmp} ${args}`.trim())) {
            return { ok: false, error: compiler.getErrorMessage ? compiler.getErrorMessage() : 'generation failed' };
        }
    } catch (e) {
        return failure(e);
    }
    const text = new TextDecoder().decode(mod.FS.readFile(tmp));
    mod.FS.unlink(tmp);
    const res = { ok: true, lang, bytes: text.length };
    if (outFile) {
        fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
        fs.writeFileSync(outFile, text);
        res.file = path.resolve(outFile);
    } else res.code = text;
    return res;
}

/** Writes the block diagrams of a program (SVG) into outDir. */
export async function diagram({ code, name = 'dsp', args = '', outDir }) {
    const compiler = await getCompiler();
    let svgs;
    try {
        svgs = new FaustSvgDiagrams(compiler).from(name, code, args || '');
    } catch (e) {
        return failure(e);
    }
    const dir = path.resolve(outDir || `${name}-svg`);
    fs.mkdirSync(dir, { recursive: true });
    const files = [];
    for (const [file, svg] of Object.entries(svgs)) {
        fs.writeFileSync(path.join(dir, file), svg);
        files.push(file);
    }
    return { ok: true, dir, main: files.includes('process.svg') ? path.join(dir, 'process.svg') : null, files };
}
