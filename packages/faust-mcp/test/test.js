// Unit tests: node test/test.js
import assert from 'assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { compile, generate_ } from '../src/faust.js';
import { render, response, sweep, compare, probe } from '../src/probe.js';
import { libSearch, libSymbol } from '../src/libdoc.js';
import { docs } from '../src/docs.js';
import { init } from '../src/init.js';

let n = 0;
const t = async (name, f) => { await f(); n++; console.log('ok', name); };

// First: after many compilations in one process, the Cmajor backend of the WebAssembly
// libfaust can throw length_error (docs/faustprobe-and-faustwasm.md, note 6).
await t('generate Cmajor, refuse an absent backend', async () => {
    const g = await generate_({ code: 'process = _;', lang: 'cmajor' });
    assert.match(g.code, /processor mydsp/);
    assert.equal((await generate_({ code: 'process = _;', lang: 'rust' })).ok, false);
});

await t('compile reports io and controls', async () => {
    const r = await compile({ code: 'import("stdfaust.lib"); process = os.osc(hslider("freq",440,20,2000,1)) <: _,_;', name: 'x' });
    assert.equal(r.ok, true);
    assert.equal(r.inputs, 0);
    assert.equal(r.outputs, 2);
    assert.equal(r.controls[0].address, '/x/freq');
});
await t('compile gives a short error and the compiler survives it', async () => {
    const r = await compile({ code: 'import("stdfaust.lib"); process = os.osc(440) : fi.lowpass(2);' });
    assert.equal(r.ok, false);
    assert.match(r.error, /number of outputs \[1\].*inputs \[2\]/s);
    assert.ok(!/Here/.test(r.error));
    assert.equal((await compile({ code: 'process = _;' })).ok, true);
});
await t('syntax error has a line', async () => {
    const r = await compile({ code: 'import("stdfaust.lib");\nprocess = +;;' });
    assert.equal(r.ok, false);
    assert.equal(r.line, 2);
});
await t('render measures a sine', async () => {
    const r = await render({ code: 'import("stdfaust.lib"); process = os.osc(hslider("freq",440,20,2000,1))*0.5;', name: 'x', params: { freq: 1000 } });
    const c = r.channels[0];
    assert.ok(Math.abs(c.peak - 0.5) < 1e-3);
    assert.ok(Math.abs(c.rms - 0.5 / Math.SQRT2) < 1e-3);
    assert.ok(Math.abs(c.dominantHz - 1000) < 10);
    assert.equal(c.nonFinite, 0);
});
await t('render finds NaN and clipping', async () => {
    const r = await render({ code: 'process = 1 : + ~ *(2);', name: 'x', seconds: 0.1 });
    assert.ok(r.channels[0].nonFinite > 0 || r.channels[0].clipped > 0);
});
await t('render: control change at a frame, descriptors, bargraphs', async () => {
    const code = 'import("stdfaust.lib"); process = os.osc(440)*en.adsr(0.01,0.1,0.7,0.2,button("gate")) <: attach(_, abs : hbargraph("level",0,1));';
    const r = await render({ code, name: 'x', params: { gate: 1 }, at: [{ param: 'gate', value: 0, time: 0.5 }], describe: ['attack', 'decay:30'] });
    assert.equal(r.ok, true);
    assert.ok(Math.abs(r.describe.attack - 0.01) < 0.01);
    assert.ok(r.channels[0].lastAboveMinus60dBSec > 0.5 && r.channels[0].lastAboveMinus60dBSec < 0.8);
    assert.ok('/x/level' in r.bargraphs);
});
await t('render: polyphonic notes through the effect', async () => {
    const code = 'import("stdfaust.lib"); freq = hslider("freq",440,20,2000,1); gain = hslider("gain",0.5,0,1,0.01); gate = button("gate");' +
        'process = os.osc(freq)*gain*en.asr(0.01,1,0.05,gate) <: _,_; effect = *(0), _;';
    const r = await render({ code, name: 'x', nvoices: 4, chords: ['57,69@0..24000'], seconds: 1 });
    assert.equal(r.ok, true);
    assert.equal(r.channels[0].peak, 0);     // the effect mutes the left channel
    assert.ok(r.channels[1].peak > 0.5);
    assert.equal(r.activeVoicesAtEnd, 0);
});
await t('sweep reduces each point', async () => {
    const r = await sweep({ code: 'import("stdfaust.lib"); process = os.osc(hslider("freq",440,20,2000,1));', name: 'x', sweep: { freq: [110, 880] }, reduce: 'f0', frames: 9600 });
    assert.ok(Math.abs(r.runs[0].f0[0] - 110) < 2 && Math.abs(r.runs[1].f0[0] - 880) < 5);
});
await t('compare two settings', async () => {
    const code = 'process = _ * hslider("g",0.5,0,1,0.01);';
    const same = await compare({ code, name: 'x', input: 'noise', frames: 4800 }, { code, name: 'x' });
    assert.equal(same.agrees, true);
    const diff = await compare({ code, name: 'x', input: 'noise', frames: 4800, paramsA: { g: 0.5 }, paramsB: { g: 0.25 } });
    assert.equal(diff.agrees, false);
    assert.equal(diff.channels[0].first_beyond.frame, 0);
});
await t('probe runs the faustprobe command line', async () => {
    const r = await probe({ code: 'import("stdfaust.lib"); process = fi.lowpass(2, 1000);', name: 'x', args: ['--check', 'reset', '-n', '480', '--quiet'] });
    assert.equal(r.ok, true);
});
await t('impulse response of a lowpass', async () => {
    const r = await render({ code: 'import("stdfaust.lib"); process = fi.lowpass(2, 1000);', name: 'x', input: 'impulse', seconds: 0.2, keepSamples: 1 });
    assert.equal(r.channels[0].nonFinite, 0);
    assert.ok(r.channels[0].lastAboveMinus60dBSec < 0.01);
});
await t('unknown control is an error', async () => {
    const r = await render({ code: 'process = hslider("a",0,0,1,0.1);', name: 'x', params: { b: 1 } });
    assert.equal(r.ok, false);
});
await t('library search and symbol', async () => {
    assert.equal(libSearch({ query: 'butterworth lowpass' }).results[0].name, 'fi.lowpass');
    const s = await libSymbol({ name: 'fi.lowpass' });
    assert.deepEqual(s.io, { inputs: 1, outputs: 1, measured: true });
    assert.match(s.source.code, /lowpass\(N,fc\)/);
    assert.equal((await libSymbol({ name: 'nosuchfunction' })).ok, false);
});
await t('response of a lowpass matches faustprobe --freqresp', async () => {
    // reference: faustprobe lp.dsp --freqresp 8 -n 4800, at 44100 Hz
    const r = await response({ code: 'import("stdfaust.lib"); process = fi.lowpass(2, hslider("fc",1000,20,20000,1));', name: 'x', sampleRate: 44100, frames: 4800, points: 8 });
    assert.equal(r.ok, true);
    assert.deepEqual(r.hz.slice(0, 3), [20, 54.4070914646, 148.006580082]);
    const want = [-9.4e-7, -3.8e-5, -0.00207, -0.11203, -3.87599, -19.25245, -38.41912, -165.12363];
    r.outputs[0].mag_db.forEach((m, i) => assert.ok(Math.abs(m - want[i]) < 1e-3, `point ${i}: ${m} vs ${want[i]}`));
    assert.ok(Math.abs(r.outputs[0].phase[4] - -1.69947) < 1e-4);
});
await t('response refuses a nonlinear or time-varying program', async () => {
    const a = await response({ code: 'import("stdfaust.lib"); process = ma.tanh;', name: 'x' });
    assert.equal(a.property, 'homogeneity');
    const b = await response({ code: 'import("stdfaust.lib"); process = *(os.osc(3));', name: 'x' });
    assert.equal(b.property, 'time_invariance');
    const c = await response({ code: 'process = 1;', name: 'x' });
    assert.equal(c.ok, false);
});
await t('a smoothed control needs settle frames, half a second by default', async () => {
    const code = 'import("stdfaust.lib"); process = fi.lowpass(2, hslider("fc",1000,20,20000,1) : si.smoo);';
    assert.equal((await response({ code, name: 'x', params: { fc: 3000 }, points: 4, settle: 0 })).ok, false);
    assert.equal((await response({ code, name: 'x', params: { fc: 3000 }, points: 4 })).ok, true);  // default settle
});
await t('commercial filter drops GPL functions', async () => {
    const all = libSearch({ query: 'reverb', limit: 100 }).results;
    const free = libSearch({ query: 'reverb', limit: 100, commercial: true }).results;
    assert.ok(all.some((x) => /GPL/.test(x.license || '')));
    assert.ok(!free.some((x) => /^A?GPL/.test(x.license || '')));
});
await t('init writes AGENTS.md, .mcp.json and skills, and is idempotent', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'faust-init-'));
    fs.writeFileSync(path.join(dir, '.mcp.json'), '{"mcpServers":{"other":{"command":"x"}}}');
    const a = init({ dir });
    assert.equal(a.ok, true);
    const conf = JSON.parse(fs.readFileSync(path.join(dir, '.mcp.json'), 'utf8'));
    assert.ok(conf.mcpServers.other && conf.mcpServers.faust);
    assert.ok(fs.existsSync(path.join(dir, '.agents/skills/faust-dsp/SKILL.md')));
    assert.ok(fs.existsSync(path.join(dir, '.claude/skills/faust-export/SKILL.md')));
    const before = fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8');
    const b = init({ dir });
    assert.equal(fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8'), before);
    assert.ok(b.actions.every((x) => /unchanged|kept/.test(x.action)));
    fs.rmSync(dir, { recursive: true });
});
if (process.env.FAUST_MCP_OFFLINE) console.log('skip docs (FAUST_MCP_OFFLINE)');
else await t('docs: list, search, section (network)', async () => {
    const l = await docs({});
    assert.ok(l.sections.some((s) => s.section === 'Manual'));
    const s = await docs({ query: 'pattern matching', limit: 3 });
    assert.ok(s.results.some((x) => /Pattern Matching/i.test(x.section)));
    const p = await docs({ page: 'manual/syntax', section: 'Recursive Composition' });
    assert.match(p.text, /A~B/);
    assert.equal((await docs({ page: 'https://example.com/x.md' })).ok, false);
});
console.log(`${n} tests passed`);
