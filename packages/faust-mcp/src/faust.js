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
import { measure, r } from './measure.js';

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
