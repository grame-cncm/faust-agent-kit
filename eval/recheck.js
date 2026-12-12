#!/usr/bin/env node
// Checks again the programs of a finished evaluation, with the current tasks.js, and rewrites
// its check.json files, results.json and summary.md: node eval/recheck.js eval/runs/NAME

import * as fs from 'fs';
import * as path from 'path';
import { TASKS } from './tasks.js';
import { checkFile } from './check.js';
import { summary } from './report.js';

const dir = process.argv[2];
if (!dir) {
    console.error('usage: node eval/recheck.js eval/runs/NAME');
    process.exit(2);
}
const file = path.join(dir, 'results.json');
const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
let changed = 0;
for (const r of doc.results) {
    const task = TASKS.find((t) => t.id === r.task);
    const runDir = path.join(dir, `${r.task}-${r.condition}-${r.rep}`);
    const check = await checkFile(r.task, path.join(runDir, task.file));
    if (check.passed !== r.check.passed || check.total !== r.check.total) {
        console.error(`${r.task}-${r.condition}-${r.rep}: ${r.check.passed}/${r.check.total} -> ${check.passed}/${check.total}`);
        changed++;
    }
    r.check = check;
    fs.writeFileSync(path.join(runDir, 'check.json'), JSON.stringify(check, null, 2));
}
fs.writeFileSync(file, JSON.stringify(doc, null, 2));
const md = summary(doc.options, doc.results);
fs.writeFileSync(path.join(dir, 'summary.md'), md);
console.error(`${changed} run(s) changed`);
console.log(md);
