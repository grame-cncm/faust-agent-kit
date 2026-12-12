// Search and look up the documentation of the Faust libraries, from the index in
// data/faust-doc/ (built by scripts/update-lib-index.js from faustwasm's own libraries).

import * as fs from 'fs';
import * as path from 'path';
import { readLibrary } from './faust.js';

const DOC_DIR = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'data', 'faust-doc');

let index = null;
const modules = new Map();

function loadIndex() {
    if (!index) {
        index = JSON.parse(fs.readFileSync(path.join(DOC_DIR, 'index.json'), 'utf8'));
        index.byLib = new Map(index.libraries.map((l) => [l.file, l]));
    }
    return index;
}

function loadModule(file) {
    if (!modules.has(file)) modules.set(file, JSON.parse(fs.readFileSync(path.join(DOC_DIR, file), 'utf8')));
    return modules.get(file);
}

function licenseOf(sym) {
    if (sym.license) return { license: sym.license, licenseFrom: 'function' };
    const lib = loadIndex().byLib.get(sym.source.file);
    if (lib && lib.license) return { license: lib.license, licenseFrom: 'library' };
    return { license: null, licenseFrom: `the default license in the header of ${sym.source.file}` };
}

function ioOf(sym) {
    const io = sym.io || {};
    if (io.inSignals === undefined) return null;
    return { inputs: io.inSignals, outputs: io.outSignals, measured: io.source === 'faust' };
}

const words = (s) => String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/** Library modules: file, prefix, number of documented functions. */
export function libModules() {
    const idx = loadIndex();
    return idx.libraries.filter((l) => l.symbolCount > 0).map((l) => ({
        file: l.file, prefix: l.aliasHints[0] || null, functions: l.symbolCount, license: l.license || null
    }));
}

/**
 * Searches the documented functions by words, ranked by where the words appear
 * (name first, then summary, usage, tags). Optional filters: module (prefix or file),
 * inputs, outputs (measured or guessed signal counts).
 */
const COPYLEFT = /^(A?GPL|LGPL-3)/; // what the commercial filter drops (a heuristic, not legal advice)

export function libSearch({ query = '', module, inputs, outputs, commercial = false, limit = 20 }) {
    const idx = loadIndex();
    const q = words(query);
    const mod = module ? String(module).replace(/\.$/, '') : null;
    const hits = [];
    for (const s of idx.symbols) {
        if (mod) {
            const lib = idx.byLib.get(s.source.file);
            const ok = s.source.file === mod || s.source.file === `${mod}.lib` || (lib && lib.aliasHints.includes(mod));
            if (!ok) continue;
        }
        if (commercial && s.license && COPYLEFT.test(s.license) && !/exception/i.test(s.license)) continue;
        const io = ioOf(s);
        if (inputs !== undefined && (!io || io.inputs !== Number(inputs))) continue;
        if (outputs !== undefined && (!io || io.outputs !== Number(outputs))) continue;
        let score = q.length ? 0 : 1;
        const name = s.name.toLowerCase();
        const fields = [words(s.summary), words(s.usage), (s.tags || []).map((t) => t.toLowerCase())];
        let matched = 0;
        for (const w of q) {
            let sc = 0;
            if (name === w) sc = 10;
            else if (name.includes(w)) sc = 6;
            else if (fields[0].some((x) => x.startsWith(w))) sc = 3;
            else if (fields[1].includes(w) || fields[2].includes(w)) sc = 1;
            if (sc) matched++;
            score += sc;
        }
        if (q.length && matched < Math.ceil(q.length / 2)) continue;
        score += matched * 2;
        // the whole query as a phrase, in the name or the summary, comes first
        const phrase = q.join(' ');
        if (q.length > 1 && (name === q.join('') || words(s.summary).join(' ').includes(phrase))) score += 8;
        if (s.qualifiedName.startsWith('dm.')) score -= 4; // demos after the functions themselves
        hits.push({ score, s });
    }
    hits.sort((a, b) => b.score - a.score || a.s.qualifiedName.localeCompare(b.s.qualifiedName));
    return {
        total: hits.length,
        results: hits.slice(0, limit).map(({ s }) => ({
            name: s.qualifiedName,
            usage: s.usage,
            io: ioOf(s),
            summary: s.summary.length > 240 ? s.summary.slice(0, 237) + '...' : s.summary,
            license: licenseOf(s).license
        }))
    };
}

function findSymbol(name) {
    const idx = loadIndex();
    const n = String(name).trim();
    return idx.symbols.find((s) => s.qualifiedName === n || s.id === n)
        || idx.symbols.find((s) => s.id === n.replace(/^(\w+)\.lib\./, '$1.'))
        || idx.symbols.filter((s) => s.name === n.replace(/^.*\./, ''));
}

/**
 * Full documentation of one function: usage, parameters, measured io, license, notes,
 * references, test code, and its source in the library file used by the compiler.
 */
export async function libSymbol({ name, source = true }) {
    let s = findSymbol(name);
    if (Array.isArray(s)) {
        if (s.length !== 1) {
            return s.length
                ? { ok: false, error: `ambiguous name "${name}"`, candidates: s.map((x) => x.qualifiedName) }
                : { ok: false, error: `no documented function "${name}"`, hint: 'use lib_search' };
        }
        s = s[0];
    }
    const lib = loadIndex().byLib.get(s.source.file);
    const detail = loadModule(lib.moduleDoc).symbols.find((x) => x.id === s.id) || s;
    const res = {
        ok: true,
        name: s.qualifiedName,
        library: s.source.file,
        import: 'import("stdfaust.lib");',
        summary: detail.summary,
        usage: detail.usage,
        params: detail.params || [],
        io: ioOf(detail),
        ...licenseOf(detail),
        notes: detail.notes || [],
        references: detail.references || [],
        testCode: detail.testCode || null
    };
    if (source) {
        try {
            const lines = (await readLibrary(s.source.file)).split('\n');
            const end = Math.min(lines.length, s.source.lineEnd + 40);
            const out = [];
            for (let i = s.source.lineEnd; i < end; i++) {
                const l = lines[i];
                if (out.length && /^\/\/[-=]{3,}/.test(l)) break; // next documented function
                out.push(l);
            }
            while (out.length && !out[out.length - 1].trim()) out.pop();
            res.source = { file: s.source.file, line: s.source.lineEnd + 1, code: out.join('\n') };
        } catch (e) {
            res.source = null;
        }
    }
    return res;
}
