// Tasks of the evaluation: a prompt, the file the agent must write, and objective checks run
// on that file with the kit's own probe (the same checks whatever the agent used).
// Each check returns {name, ok, detail}.

import { compile } from '../packages/faust-mcp/src/faust.js';
import { render, response, sweep, compare } from '../packages/faust-mcp/src/probe.js';

const near = (x, want, tol) => typeof x === 'number' && Math.abs(x - want) <= tol;
const fmt = (x) => (typeof x === 'number' ? String(Math.round(x * 100) / 100) : String(x));

/** The checks every task starts with: it compiles, with this many inputs and outputs and these controls. */
async function basics(prog, { inputs, outputs, controls = [] }) {
    const c = await compile(prog);
    const out = [{ name: 'compiles', ok: c.ok, detail: c.ok ? '' : c.error }];
    if (!c.ok) return { out, c };
    out.push({ name: `${inputs} in, ${outputs} out`, ok: c.inputs === inputs && c.outputs === outputs, detail: `${c.inputs} in, ${c.outputs} out` });
    const labels = c.controls.map((x) => x.label);
    for (const k of controls) out.push({ name: `control "${k}"`, ok: labels.includes(k), detail: labels.join(', ') });
    return { out, c };
}

/** Magnitudes in dB at the frequencies of a log grid. */
async function magnitudes(prog, params, fmin, fmax, points) {
    // the default settle (half a second) lets a control smoothed with si.smoo reach its value
    const r = await response({ ...prog, params, fmin, fmax, points });
    if (!r.ok) return { error: r.error.split('\n').slice(0, 2).join(' ') };
    return { hz: r.hz, db: r.outputs[0].mag_db };
}

export const TASKS = [
    {
        id: 'lowpass4',
        file: 'lowpass.dsp',
        prompt:
            'Write lowpass.dsp, a Faust program: a mono 4th-order Butterworth lowpass filter whose cutoff frequency is set by a ' +
            'horizontal slider labelled "cutoff" (Hz, 20 to 20000, default 1000).',
        async check(prog) {
            const { out, c } = await basics(prog, { inputs: 1, outputs: 1, controls: ['cutoff'] });
            if (!c.ok) return out;
            const m = await magnitudes(prog, { cutoff: 1000 }, 125, 4000, 6); // 125 250 500 1000 2000 4000
            if (m.error) return [...out, { name: 'linear response', ok: false, detail: m.error }];
            out.push({ name: 'flat passband (125 Hz within 0.2 dB)', ok: near(m.db[0], 0, 0.2), detail: fmt(m.db[0]) });
            out.push({ name: '-3 dB at the cutoff (within 0.5 dB)', ok: near(m.db[3], -3.01, 0.5), detail: fmt(m.db[3]) });
            out.push({ name: '24 dB per octave (2 kHz: -24 dB within 2 dB)', ok: near(m.db[4], -24.1, 2), detail: fmt(m.db[4]) });
            const m2 = await magnitudes(prog, { cutoff: 4000 }, 4000, 4000, 1);
            out.push({ name: 'the cutoff control moves the cutoff (4 kHz: -3 dB)', ok: !m2.error && near(m2.db[0], -3.01, 0.5), detail: m2.error || fmt(m2.db[0]) });
            return out;
        }
    },
    {
        id: 'peq',
        file: 'peak.dsp',
        prompt:
            'Write peak.dsp, a Faust program: a mono one-band peaking equalizer with three horizontal sliders, labelled "freq" ' +
            '(center frequency in Hz, 20 to 20000, default 1000), "gain" (dB, -24 to 24, default 0) and "q" (0.1 to 10, default 1).',
        async check(prog) {
            const { out, c } = await basics(prog, { inputs: 1, outputs: 1, controls: ['freq', 'gain', 'q'] });
            if (!c.ok) return out;
            const up = await magnitudes(prog, { freq: 1000, gain: 6, q: 1 }, 62.5, 16000, 9); // octaves, 1000 is the 5th
            if (up.error) return [...out, { name: 'linear response', ok: false, detail: up.error }];
            out.push({ name: '+6 dB at the center for gain 6 (within 0.3 dB)', ok: near(up.db[4], 6, 0.3), detail: fmt(up.db[4]) });
            out.push({ name: 'unity far from the center (62.5 Hz and 16 kHz within 0.5 dB)', ok: near(up.db[0], 0, 0.5) && near(up.db[8], 0, 0.5), detail: `${fmt(up.db[0])}, ${fmt(up.db[8])}` });
            const down = await magnitudes(prog, { freq: 1000, gain: -6, q: 1 }, 1000, 1000, 1);
            out.push({ name: '-6 dB at the center for gain -6', ok: !down.error && near(down.db[0], -6, 0.3), detail: down.error || fmt(down.db[0]) });
            const moved = await magnitudes(prog, { freq: 4000, gain: 6, q: 1 }, 4000, 4000, 1);
            out.push({ name: 'the freq control moves the center', ok: !moved.error && near(moved.db[0], 6, 0.3), detail: moved.error || fmt(moved.db[0]) });
            const flat = await magnitudes(prog, { freq: 1000, gain: 0, q: 1 }, 62.5, 16000, 9);
            out.push({ name: 'flat at gain 0 (within 0.1 dB)', ok: !flat.error && flat.db.every((x) => near(x, 0, 0.1)), detail: flat.error || flat.db.map(fmt).join(' ') });
            return out;
        }
    },
    {
        id: 'synth',
        file: 'synth.dsp',
        prompt:
            'Write synth.dsp, a Faust program: one voice of a subtractive synthesizer that the Faust polyphonic architectures can ' +
            'play, with the standard controls "freq" (Hz), "gain" (0 to 1) and "gate" (a button); a band-limited sawtooth ' +
            'through a resonant lowpass filter, an ADSR envelope triggered by gate with a release of about 0.3 seconds, and a stereo output.',
        async check(prog) {
            const { out, c } = await basics(prog, { inputs: 0, outputs: 2, controls: ['freq', 'gain', 'gate'] });
            if (!c.ok) return out;
            const s = await sweep({ ...prog, params: { gate: 1, gain: 0.5 }, sweep: { freq: [110, 440] }, reduce: 'f0', skip: 4800, frames: 48000 });
            const f0 = s.ok ? s.runs.map((x) => x.f0[0]) : [];
            out.push({ name: 'pitch follows freq (110 and 440 Hz within 2 %)', ok: s.ok && near(f0[0], 110, 2.2) && near(f0[1], 440, 8.8), detail: s.ok ? f0.map(fmt).join(', ') : s.error });
            const r = await render({ ...prog, nvoices: 4, notes: ['57:100@0..24000'], seconds: 1.5 });
            if (!r.ok) return [...out, { name: 'polyphonic render', ok: false, detail: r.error }];
            const ch = r.channels[0];
            out.push({ name: 'finite, no clipping', ok: r.channels.every((x) => x.nonFinite === 0 && x.clipped === 0), detail: `peak ${fmt(ch.peak)}` });
            out.push({ name: 'audible note', ok: ch.peakDb > -30, detail: `${fmt(ch.peakDb)} dB` });
            out.push({ name: 'release ends the note (silent before 1.3 s after a note-off at 0.5 s)', ok: ch.lastAboveMinus60dBSec > 0.5 && ch.lastAboveMinus60dBSec < 1.3, detail: `${fmt(ch.lastAboveMinus60dBSec)} s` });
            return out;
        }
    },
    {
        id: 'tremolo',
        file: 'tremolo.dsp',
        prompt:
            'Write tremolo.dsp, a Faust program: a mono tremolo, a sinusoidal amplitude modulation with two horizontal sliders ' +
            'labelled "rate" (Hz, 0.1 to 20, default 5) and "depth" (0 to 1, default 0.5). At depth 0 the signal passes unchanged; ' +
            'at depth 1 the gain swings between 0 and 1.',
        async check(prog) {
            const { out, c } = await basics(prog, { inputs: 1, outputs: 1, controls: ['rate', 'depth'] });
            if (!c.ok) return out;
            const same = await compare({ ...prog, input: 'noise', frames: 48000, skip: 9600, paramsA: { depth: 0 }, relTolerance: 1e-4 }, { code: 'process = _;', name: 'identity' });
            out.push({ name: 'depth 0 leaves the signal unchanged', ok: same.ok && same.agrees, detail: same.ok ? `max_abs ${same.channels[0].max_abs}` : same.error });
            // a full-scale sine times a gain swinging between 0 and 1: RMS 0.707 x sqrt(3/8) = 0.433
            const r = await render({ ...prog, input: 'sine:1000', params: { depth: 1, rate: 5 }, seconds: 2, skip: 9600 });
            out.push({ name: 'depth 1: RMS of a full-scale sine 0.43 (within 0.05)', ok: r.ok && near(r.channels[0].rms, 0.433, 0.05), detail: r.ok ? fmt(r.channels[0].rms) : r.error });
            out.push({ name: 'depth 1: gain reaches 1', ok: r.ok && near(r.channels[0].peak, 1, 0.02), detail: r.ok ? fmt(r.channels[0].peak) : '' });
            return out;
        }
    },
    {
        id: 'compressor',
        file: 'compressor.dsp',
        prompt:
            'Write compressor.dsp, a Faust program: a mono feed-forward dynamic range compressor with horizontal sliders labelled ' +
            '"threshold" (dB, -60 to 0, default -20), "ratio" (1 to 20, default 4), "attack" (ms, default 10) and "release" ' +
            '(ms, default 100). No makeup gain.',
        async check(prog) {
            const { out, c } = await basics(prog, { inputs: 1, outputs: 1, controls: ['threshold', 'ratio', 'attack', 'release'] });
            if (!c.ok) return out;
            const level = async (params) => {
                const r = await render({ ...prog, input: 'sine:1000', params, seconds: 1, skip: 24000 });
                return r.ok ? r.channels[0].rmsDb : r.error;
            };
            // a full-scale sine: RMS -3 dBFS, peak 0 dBFS; 4:1 above -20 dB gives -15 to -16 dB
            const a = await level({ threshold: -20, ratio: 4 });
            out.push({ name: 'threshold -20, ratio 4: output RMS -19 to -14.5 dBFS', ok: typeof a === 'number' && a > -19 && a < -14.5, detail: fmt(a) });
            const b = await level({ threshold: -20, ratio: 1 });
            out.push({ name: 'ratio 1 leaves the level (-3 dBFS within 0.5 dB)', ok: near(b, -3.01, 0.5), detail: fmt(b) });
            const d = await level({ threshold: 0, ratio: 4 });
            out.push({ name: 'threshold 0: little reduction (RMS above -6 dBFS)', ok: typeof d === 'number' && d > -6, detail: fmt(d) });
            return out;
        }
    }
];
