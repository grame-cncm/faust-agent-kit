#!/usr/bin/env node
// Copies the skills of the kit (../../skills) into the package before packing, so that
// `faust-mcp init` can install them from npm.
import * as fs from 'fs';
import * as path from 'path';

const here = path.dirname(new URL(import.meta.url).pathname);
const src = path.join(here, '..', '..', '..', 'skills');
const dst = path.join(here, '..', 'skills');
fs.rmSync(dst, { recursive: true, force: true });
fs.cpSync(src, dst, { recursive: true, filter: (f) => path.basename(f) !== '.DS_Store' });
console.error(`skills copied: ${fs.readdirSync(dst).join(', ')}`);
