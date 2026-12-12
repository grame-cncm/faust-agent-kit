#!/usr/bin/env node
// Regenerates data/faust-doc/ (the library documentation index used by lib_search and
// lib_symbol) from the very .lib files embedded in the installed @grame/faustwasm, so that
// the documentation matches the libraries the compiler uses.
//
//   FAUSTLIBRARIES=~/src/faustlibraries node scripts/update-lib-index.js
//
// Needs python3 and a faustlibraries checkout (for scripts/build_faust_doc_index.py).
// With a native `faust` in PATH, the io counts are measured (--measure-io), else guessed.
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFileSync, spawnSync } from 'child_process';
import { createRequire } from 'module';
import { instantiateFaustModuleFromFile } from '@grame/faustwasm/dist/esm/index.js';

const require = createRequire(import.meta.url);
const here = path.dirname(new URL(import.meta.url).pathname);
const FW = path.dirname(require.resolve('@grame/faustwasm/package.json'));
const libsRepo = process.env.FAUSTLIBRARIES || process.argv[2];
if (!libsRepo) {
    console.error('usage: FAUSTLIBRARIES=<faustlibraries checkout> node scripts/update-lib-index.js');
    process.exit(2);
}
const builder = path.join(libsRepo, 'scripts/build_faust_doc_index.py');
if (!fs.existsSync(builder)) {
    console.error(`not found: ${builder}`);
    process.exit(2);
}

const mod = await instantiateFaustModuleFromFile(path.join(FW, 'libfaust-wasm/libfaust-wasm.js'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'faust-libs-'));
let count = 0;
for (const f of mod.FS.readdir('/usr/share/faust')) {
    const p = `/usr/share/faust/${f}`;
    if (f.endsWith('.lib') && mod.FS.isFile(mod.FS.stat(p).mode)) {
        fs.writeFileSync(path.join(tmp, f), mod.FS.readFile(p));
        count++;
    }
}
console.error(`${count} libraries extracted from faustwasm ${require('@grame/faustwasm/package.json').version} to ${tmp}`);

// the builder measures io only for the libraries of the checkout it belongs to
fs.cpSync(path.join(libsRepo, 'scripts'), path.join(tmp, 'scripts'), { recursive: true });
const out = path.join(here, '..', 'data', 'faust-doc');
fs.rmSync(out, { recursive: true, force: true });
const hasFaust = spawnSync('faust', ['--version']).status === 0;
const args = [path.join(tmp, 'scripts/build_faust_doc_index.py'), '--repo-root', tmp, '--output', path.join(tmp, 'full.json'), '--split-output-dir', out];
if (hasFaust) args.push('--measure-io');
execFileSync('python3', ['-I', ...args], { stdio: 'inherit' });
const index = JSON.parse(fs.readFileSync(path.join(out, 'index.json'), 'utf8'));
index.faustwasm = require('@grame/faustwasm/package.json').version;
// the license a library declares applies to its functions that declare none
for (const lib of index.libraries) {
    const file = path.join(tmp, lib.file);
    const m = fs.existsSync(file) && fs.readFileSync(file, 'utf8').match(/^declare\s+license\s+"([^"]+)"/m);
    if (m) lib.license = m[1];
}
fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify(index));
fs.rmSync(tmp, { recursive: true, force: true });
console.error(`${index.symbols.length} symbols written to ${out}${hasFaust ? '' : ' (io guessed: no native faust)'}`);
