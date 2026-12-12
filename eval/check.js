#!/usr/bin/env node
// Checks one program against one task: node eval/check.js TASK FILE.dsp (JSON on stdout).

import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { mountIncludeDir } from '../packages/faust-mcp/src/faust.js';
import { TASKS } from './tasks.js';

/** Runs the checks of a task on a .dsp file; {task, file, passed, total, ok, checks}. */
export async function checkFile(taskId, file) {
    const task = TASKS.find((t) => t.id === taskId);
    if (!task) throw new Error(`unknown task ${taskId} (${TASKS.map((t) => t.id).join(', ')})`);
    if (!fs.existsSync(file)) return { task: taskId, file, passed: 0, total: 1, ok: false, checks: [{ name: 'file written', ok: false, detail: `${path.basename(file)} is missing` }] };
    const dir = path.dirname(path.resolve(file));
    const inc = await mountIncludeDir(dir);
    const prog = { code: fs.readFileSync(file, 'utf8'), name: path.basename(file, '.dsp').replace(/[^A-Za-z0-9_]/g, '_'), dir, args: inc ? `-I ${inc}` : '' };
    let checks;
    try {
        checks = await task.check(prog);
    } catch (e) {
        checks = [{ name: 'checker', ok: false, detail: String(e.message || e) }];
    }
    const passed = checks.filter((c) => c.ok).length;
    return { task: taskId, file, passed, total: checks.length, ok: passed === checks.length, checks };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const [taskId, file] = process.argv.slice(2);
    checkFile(taskId, file).then((r) => {
        console.log(JSON.stringify(r, null, 2));
        process.exitCode = r.ok ? 0 : 1;
    });
}
