// Unit tests: node test/test.js
import assert from 'assert/strict';
import { compile, render } from '../src/faust.js';
import { libSearch, libSymbol } from '../src/libdoc.js';

let n = 0;
const t = async (name, f) => { await f(); n++; console.log('ok', name); };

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
    const r = await render({ code: 'import("stdfaust.lib"); process = os.osc(hslider("freq",440,20,2000,1))*0.5;', params: { freq: 1000 } });
    const c = r.channels[0];
    assert.ok(Math.abs(c.peak - 0.5) < 1e-3);
    assert.ok(Math.abs(c.rms - 0.5 / Math.SQRT2) < 1e-3);
    assert.ok(Math.abs(c.dominantHz - 1000) < 10);
    assert.equal(c.nonFinite, 0);
});
await t('render finds NaN and clipping', async () => {
    const r = await render({ code: 'process = 1 : + ~ *(2);', seconds: 0.1 });
    assert.ok(r.channels[0].nonFinite > 0 || r.channels[0].clipped > 0);
});
await t('impulse response of a lowpass', async () => {
    const r = await render({ code: 'import("stdfaust.lib"); process = fi.lowpass(2, 1000);', input: 'impulse', seconds: 0.2, keepSamples: 1 });
    assert.equal(r.channels[0].nonFinite, 0);
    assert.ok(r.channels[0].lastAboveMinus60dBSec < 0.01);
});
await t('unknown control is an error', async () => {
    const r = await render({ code: 'process = hslider("a",0,0,1,0.1);', params: { b: 1 } });
    assert.equal(r.ok, false);
});
await t('library search and symbol', async () => {
    assert.equal(libSearch({ query: 'butterworth lowpass' }).results[0].name, 'fi.lowpass');
    const s = await libSymbol({ name: 'fi.lowpass' });
    assert.deepEqual(s.io, { inputs: 1, outputs: 1, measured: true });
    assert.match(s.source.code, /lowpass\(N,fc\)/);
    assert.equal((await libSymbol({ name: 'nosuchfunction' })).ok, false);
});
console.log(`${n} tests passed`);
