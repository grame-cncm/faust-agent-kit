// Compiles and renders every .dsp of a folder: node test/bench.js DIR
// Effects get noise as input; controls named gate/trigger are set to 1.
import * as fs from 'fs';
import * as path from 'path';
import { compile } from '../src/faust.js';
import { render } from '../src/probe.js';

const dir = process.argv[2];
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.dsp')).sort();
const rows = [];
for (const f of files) {
    const file = path.join(dir, f);
    const code = fs.readFileSync(file, 'utf8');
    const name = f.replace(/\.dsp$/, '').replace(/\W/g, '_');
    const t0 = Date.now();
    const c = await compile({ code, name });
    const ms = Date.now() - t0;
    if (!c.ok) { rows.push({ f, status: 'compile error', info: c.error.split('\n')[0] }); continue; }
    const params = {};
    for (const k of c.controls) if (/gate|trig/i.test(k.label) && k.kind !== 'hbargraph' && k.kind !== 'vbargraph') params[k.address] = 1;
    const r = await render({ code, name, dir: path.resolve(dir), params, input: c.inputs ? 'noise' : 'none', seconds: 1 });
    if (!r.ok) { rows.push({ f, status: 'render error', info: r.error }); continue; }
    const nan = r.channels.reduce((a, ch) => a + ch.nonFinite, 0);
    const peak = Math.max(...r.channels.map((ch) => ch.peak));
    const silent = peak === 0;
    rows.push({ f, status: nan ? 'NaN' : silent ? 'silent' : 'ok', info: `${c.inputs}->${c.outputs} compile ${ms} ms, peak ${peak.toFixed(3)}${Object.keys(params).length ? ' (gate=1)' : ''}` });
}
for (const r of rows) console.log(`${r.status.padEnd(14)} ${r.f.padEnd(28)} ${r.info}`);
const count = (s) => rows.filter((r) => r.status === s).length;
console.log(`\n${files.length} programs: ${count('ok')} ok, ${count('silent')} silent, ${count('NaN')} NaN, ${count('compile error')} compile errors, ${count('render error')} render errors`);
