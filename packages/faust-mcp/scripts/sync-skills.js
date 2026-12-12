#!/usr/bin/env node
// Copies the skills of the kit (../../skills) into the package before packing, so that
// `faust-mcp init` can install them from npm, and into ../../plugin/skills, the skills-only
// plugin submitted to the Claude plugin directory.
import * as fs from 'fs';
import * as path from 'path';

const here = path.dirname(new URL(import.meta.url).pathname);
const kit = path.join(here, '..', '..', '..');
const src = path.join(kit, 'skills');
for (const dst of [path.join(here, '..', 'skills'), path.join(kit, 'plugin', 'skills')]) {
  fs.rmSync(dst, { recursive: true, force: true });
  fs.cpSync(src, dst, { recursive: true, filter: (f) => path.basename(f) !== '.DS_Store' });
  console.error(`skills copied to ${path.relative(kit, dst)}: ${fs.readdirSync(dst).join(', ')}`);
}
