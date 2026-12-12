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
} from '@grame/faustwasm/dist/esm/index.js';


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
        faustprobe: (await import('@grame/faustprobe')).VERSION,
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
