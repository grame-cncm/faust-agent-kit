// The measuring tools of faust-mcp, on @grame/faustprobe (the TypeScript port of the probe
// of faust-rs): render with scheduled changes, polyphony and descriptors, frequency
// response, sweeps, comparisons, and the probe's own command line. Every tool runs the
// probe in memory over the libfaust that faust-mcp already loaded.

import * as fs from 'fs';
import * as path from 'path';
import { ProbeCompiler, runInMemory, decodeAudio } from '@grame/faustprobe';
import { getCompiler } from './faust.js';
import { measure, db, r } from './measure.js';

let probeCompiler = null;

async function getProbeCompiler() {
    if (!probeCompiler) probeCompiler = new ProbeCompiler(await getCompiler());
    return probeCompiler;
}

/** Above this share of the energy in the last tenth, a response was cut while ringing. */
const RINGING = 1e-6;

/**
 * The in-memory files of a program: the source as src/NAME.dsp, the .lib and .dsp files of
 * its folder beside it (so that it can import them), and extra files (input audio, a second
 * program).
 */
function filesOf({ code, name, dir }, extra = {}) {
    const files = {};
    if (dir) {
        for (const f of fs.readdirSync(dir)) {
            const p = path.join(dir, f);
            if (/\.(lib|dsp)$/.test(f) && fs.statSync(p).isFile() && fs.statSync(p).size < 4e6) files[`src/${f}`] = fs.readFileSync(p, 'utf8');
        }
    }
    const main = `src/${name}.dsp`;
    files[main] = code;
    return { main, files: { ...files, ...extra } };
}

function probeError(stderr) {
    const text = stderr.replace(/^faustprobe: /gm, '').trim();
    const res = { ok: false, error: text };
    const line = text.match(/(?:^|\s)[^\s:]+\.dsp ?: ?(\d+) ?:/);
    if (line) res.line = Number(line[1]);
    return res;
}

/** Runs the probe; returns {ok, json, stdout, stderr, written} or a failure. */
async function run(argv, files) {
    const res = await runInMemory(await getProbeCompiler(), argv, files);
    let json = null;
    if (argv.includes('json')) {
        try {
            json = JSON.parse(res.stdout);
        } catch (e) { /* not a JSON run */ }
    }
    // a failed check (compare, fail-above) still prints its report
    if (res.status !== 0) return { ...probeError(res.stderr || res.stdout), status: res.status, ...(json ? { json } : {}) };
    return { ok: true, json, stdout: res.stdout, stderr: res.stderr, written: res.written };
}

/** The --in argument for an input spec; a .wav path is read and added to the files. */
function inputArg(input, extra) {
    const s = String(input ?? 'zero');
    if (s === 'none' || s === 'silence') return 'zero';
    if (s === 'noise') return 'white';
    if (/^noise:\d+$/.test(s)) return s.replace('noise', 'white');
    if (/^(zero|impulse(:\d+)?|dc|white(:\d+)?|sine:[\d.]+)$/.test(s)) return s;
    const file = s.replace(/^(file|wav):/, '');
    if (/\.(wav|npy|f64|f32)$/i.test(file)) {
        const key = `in/${path.basename(file)}`;
        extra[key] = new Uint8Array(fs.readFileSync(file));
        return `file:${key}`;
    }
    throw new Error(`unknown input "${s}": use none, impulse, impulse:CH, noise, noise:SEED, dc, sine:HZ, or a .wav path`);
}

function setArgs(params, flag = '--set') {
    const out = [];
    for (const [k, v] of Object.entries(params || {})) out.push(flag, `${k}=${v}`);
    return out;
}

const framesOf = ({ frames, seconds, sampleRate }, dflt) => Math.max(1, Math.round(frames ?? (seconds ?? dflt) * sampleRate));

/** Common rendering arguments. */
function renderArgs(p, extra) {
    const argv = ['--sr', String(p.sampleRate), '-n', String(framesOf(p, 1)), '--in', inputArg(p.input, extra)];
    if (p.skip) argv.push('--skip', String(p.skip));
    if (p.double) argv.push('--double');
    argv.push(...setArgs(p.params));
    return argv;
}

/**
 * Renders a program offline and measures each output: faustprobe's statistics (peak, RMS, DC,
 * first non-finite sample...), plus levels in dB, clipping, the end of the sound, the dominant
 * frequency and the spectral centroid; bargraphs, descriptors (loudness, attack, decay,
 * sustain, centroid, width, LUFS, LRA, true peak), polyphonic notes and chords with the
 * program's effect, and control changes at exact frames.
 */
export async function render(p) {
    const opt = { sampleRate: 48000, ...p };
    const extra = {};
    let argv;
    try {
        argv = renderArgs(opt, extra);
    } catch (e) {
        return { ok: false, error: e.message };
    }
    const { main, files } = filesOf(opt, extra);
    for (const ev of opt.at || []) {
        const frame = ev.frame ?? Math.round((ev.time ?? 0) * opt.sampleRate);
        argv.push('--at', String(frame), `${ev.param}=${ev.value}`);
    }
    if (opt.nvoices) argv.push('--nvoices', String(opt.nvoices));
    for (const n of opt.notes || []) argv.push('--note', n);
    for (const c of opt.chords || []) argv.push('--chord', c);
    if ((opt.notes || opt.chords) && !opt.nvoices) return { ok: false, error: 'notes and chords need nvoices (e.g. 8)' };
    const describe = Array.isArray(opt.describe) ? opt.describe.join(',') : opt.describe;
    if (describe) argv.push('--describe', describe);
    if (!opt.nvoices) argv.push('--bargraphs');
    argv.push('--quiet', '--format', 'json', '--out', 'out/render.wav', main);
    const res = await run(argv, files);
    if (!res.ok) return res;
    const doc = res.json;
    const runData = doc.runs ? doc.runs[0] : doc;
    const audio = decodeAudio('render.wav', res.written['out/render.wav']);
    const channels = runData.channels.map((c, i) => {
        const m = measure(audio.channels[i], opt.sampleRate, { fromStart: /^impulse/.test(String(opt.input)) });
        return {
            peak: r(c.peak), peakDb: db(c.peak), peakAt: c.peak_at ?? null,
            rms: r(c.rms), rmsDb: db(c.rms), dc: r(c.dc),
            nonFinite: m.nonFinite, firstNonFinite: c.first_non_finite ?? null,
            clipped: m.clipped, subnormal: c.subnormal,
            lastAboveMinus60dBSec: m.lastAboveMinus60dBSec, dominantHz: m.dominantHz, centroidHz: m.centroidHz
        };
    });
    const out = {
        ok: true, name: opt.name, sampleRate: doc.sr, frames: runData.window?.frames ?? doc.frames,
        input: String(opt.input ?? 'none'), set: { ...(opt.params || {}), ...(runData.set || {}) }, channels
    };
    if (runData.bargraphs && Object.keys(runData.bargraphs).length) out.bargraphs = runData.bargraphs;
    if (runData.describe) out.describe = runData.describe;
    if (doc.nvoices) {
        out.nvoices = doc.nvoices;
        out.activeVoicesAtEnd = doc.active_voices;
    }
    if (opt.keepSamples) out.firstSamples = audio.channels.map((ch) => Array.from(ch.subarray(0, opt.keepSamples), (v) => r(v, 7)));
    if (opt.wav) {
        fs.mkdirSync(path.dirname(path.resolve(opt.wav)), { recursive: true });
        fs.writeFileSync(opt.wav, res.written['out/render.wav']);
        out.wav = path.resolve(opt.wav);
    }
    return out;
}

/**
 * Frequency response of a linear program (faustprobe --freqresp): magnitude in dB and phase
 * in radians per output, at log-spaced frequencies, after the homogeneity, time-invariance and
 * superposition checks; a refusal says which property breaks, where, and its usual cause.
 */
export async function response(p) {
    const opt = { sampleRate: 48000, points: 24, fmin: 20, ...p };
    const fmax = opt.fmax ?? opt.sampleRate / 2;
    const { main, files } = filesOf(opt);
    const argv = ['--sr', String(opt.sampleRate), '-n', String(framesOf(opt, 1)),
        '--freqresp', `${opt.points}:${opt.fmin}:${fmax}`, ...setArgs(opt.params)];
    // smoothed controls (si.smoo) start from 0: half a second of silence lets them settle
    const settle = opt.settle ?? Math.round(opt.sampleRate / 2);
    if (settle) argv.push('--settle', String(settle));
    if (opt.input !== undefined) argv.push('--in', `impulse:${opt.input}`);
    if (opt.double) argv.push('--double');
    if (opt.tolerance) argv.push('--linearity-tolerance', String(opt.tolerance));
    argv.push('--format', 'json', main);
    const res = await run(argv, files);
    if (!res.ok) {
        const m = res.error.match(/^\s*(homogeneity|time invariance|superposition):/m);
        if (m) {
            res.property = m[1].replace(' ', '_');
            const first = res.error.match(/first: frame (\d+), out(\d+)/);
            if (first) { res.frame = Number(first[1]); res.output = Number(first[2]); }
            const cause = res.error.match(/usual cause: (.+)/);
            if (cause) res.usualCause = cause[1].trim();
        }
        return res;
    }
    const fr = res.json.freqresp;
    const run0 = fr.runs[0];
    const outputs = run0.outputs.map((o) => ({
        output: o.output, peak: r(o.peak),
        mag_db: o.mag_db.map((v) => (Number.isFinite(v) ? r(v, 4) : null)),
        phase: o.phase.map((v) => r(v, 5)),
        tail_energy_fraction: o.tail_energy_fraction,
        ringing: o.tail_energy_fraction !== null && o.tail_energy_fraction > RINGING
    }));
    return {
        ok: true, name: opt.name, sampleRate: res.json.sr, frames: res.json.frames, settle,
        input: fr.input, set: { ...(opt.params || {}), ...(run0.set || {}) }, hz: fr.hz, linearity: run0.linearity, outputs,
        note: outputs.some((o) => o.ringing) ? 'still ringing at the end of the window: raise frames' : undefined
    };
}

/**
 * Renders a program once per point of a sweep (the cartesian product of control values),
 * and reduces each output to one number: rms, peak, energy, dc, f0, sfdr or thd.
 */
export async function sweep(p) {
    const opt = { sampleRate: 48000, reduce: 'rms', ...p };
    const extra = {};
    let argv;
    try {
        argv = renderArgs(opt, extra);
    } catch (e) {
        return { ok: false, error: e.message };
    }
    const { main, files } = filesOf(opt, extra);
    const axes = Object.entries(opt.sweep || {});
    if (!axes.length && !opt.points) return { ok: false, error: 'give sweep, e.g. {"freq": [110, 220, 440]}' };
    for (const [k, vals] of axes) argv.push('--sweep', `${k}=${vals.join(',')}`);
    if (opt.points) {
        files['in/points.csv'] = opt.points;
        argv.push('--points', 'in/points.csv');
    }
    argv.push('--reduce', opt.reduce);
    if (opt.f0) argv.push('--f0', String(opt.f0));
    argv.push('--format', 'json', main);
    const res = await run(argv, files);
    if (!res.ok) return res;
    const red = res.json.reduce;
    return {
        ok: true, name: opt.name, sampleRate: res.json.sr, frames: res.json.frames, input: String(opt.input ?? 'none'),
        reduce: red, runs: res.json.runs.map((x) => ({ set: x.set, [red]: x[red] }))
    };
}

/**
 * Renders two programs (or one program with two settings) with the same excitation and
 * compares their outputs sample by sample: identical, or the largest differences and the
 * first frame beyond the tolerance. For a refactoring or an optimization that must not change
 * the sound.
 */
export async function compare(p, other) {
    const opt = { sampleRate: 48000, ...p };
    const extra = {};
    let argv;
    try {
        argv = renderArgs({ ...opt, params: undefined }, extra);
    } catch (e) {
        return { ok: false, error: e.message };
    }
    const a = filesOf(opt, extra);
    let target = a.main;
    if (other) {
        const otherName = other.name === opt.name ? `${other.name}_b` : other.name;
        const b = filesOf({ ...other, name: otherName });
        Object.assign(a.files, b.files);
        target = b.main;
    }
    argv.push(...setArgs(opt.params), ...setArgs(opt.paramsA, '--set-a'), ...setArgs(opt.paramsB, '--set-b'));
    argv.push('--compare', target);
    if (opt.tolerance !== undefined) argv.push('--tolerance', String(opt.tolerance));
    if (opt.relTolerance !== undefined) argv.push('--rel-tolerance', String(opt.relTolerance));
    argv.push('--quiet', '--format', 'json', a.main);
    const res = await run(argv, a.files);
    const run0 = res.json && res.json.runs && res.json.runs[0];
    if (!run0 || !run0.compare) return res;
    return {
        ok: true, agrees: run0.compare.agrees, ...(run0.compare.agrees ? {} : { report: res.error }), sampleRate: res.json.sr, frames: res.json.frames,
        input: String(opt.input ?? 'none'), channels: run0.compare.channels
    };
}

/**
 * Runs the faustprobe command line itself, in memory: args as on the command line, with the
 * program as src/NAME.dsp (its folder's .lib and .dsp beside it). Files it writes (--out,
 * --svg) go to outDir when given.
 */
export async function probe(p) {
    const { main, files } = filesOf(p);
    const args = (p.args || []).map((a) => (a === '$DSP' ? main : a));
    if (!args.includes(main)) args.push(main);
    const res = await runInMemory(await getProbeCompiler(), args, files);
    const out = { ok: res.status === 0, status: res.status, program: main };
    if (args.includes('json') && res.status === 0) {
        try { out.json = JSON.parse(res.stdout); } catch (e) { out.stdout = res.stdout; }
    } else out.stdout = res.stdout.length > 100000 ? res.stdout.slice(0, 100000) + '\n[truncated]' : res.stdout;
    if (res.stderr) out.stderr = res.stderr;
    const written = Object.keys(res.written);
    if (written.length) {
        if (p.outDir) {
            for (const [f, bytes] of Object.entries(res.written)) {
                const dst = path.join(p.outDir, f);
                fs.mkdirSync(path.dirname(dst), { recursive: true });
                fs.writeFileSync(dst, bytes);
            }
            out.outDir = path.resolve(p.outDir);
        }
        out.written = written;
    }
    return out;
}
