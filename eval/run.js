#!/usr/bin/env node
// Runs Claude Code on the tasks of tasks.js, without and with the kit, and checks what it wrote.
//
//   node eval/run.js [--tasks a,b] [--conditions native,kit] [--model sonnet] [--reps 1]
//                    [--budget 1.5] [--timeout 900] [--out eval/runs/NAME]
//
// Conditions, each in a fresh folder of the system's temporary directory:
//   bare    no compiler: the agent writes the file with no way to run it
//   native  the native faust compiler on the command line (Bash "faust ..." only)
//   kit     native, plus what `faust-mcp init` sets up: the faust MCP server (this checkout),
//           AGENTS.md (imported by CLAUDE.md) and the three skills
// User settings, user skills and other MCP servers are not loaded (--setting-sources project,
// --strict-mcp-config); web access is denied. Each run gets a budget cap (--max-budget-usd).
// Results: one folder per run (transcript.jsonl, the files written, check.json) and
// results.json + summary.md in the output folder.

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { TASKS } from './tasks.js';
import { checkFile } from './check.js';
import { init } from '../packages/faust-mcp/src/init.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.resolve(HERE, '../packages/faust-mcp/src/cli.js');

function args() {
    const a = process.argv.slice(2);
    const o = { tasks: TASKS.map((t) => t.id), conditions: ['native', 'kit'], model: 'claude-sonnet-5-5', reps: 1, budget: 1.5, timeout: 900 };
    for (let i = 0; i < a.length; i++) {
        const v = () => a[++i];
        switch (a[i]) {
            case '--tasks': o.tasks = v().split(','); break;
            case '--conditions': o.conditions = v().split(','); break;
            case '--model': o.model = v(); break;
            case '--reps': o.reps = Number(v()); break;
            case '--budget': o.budget = Number(v()); break;
            case '--timeout': o.timeout = Number(v()); break;
            case '--out': o.out = v(); break;
            default: throw new Error(`unknown option ${a[i]}`);
        }
    }
    o.out ||= path.join(HERE, 'runs', new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19));
    return o;
}

const SUFFIX = '\n\nWork in the current directory. The program must compile and do what is asked; check it as well as you can. ' +
    'When it is done, answer with one line: DONE.';

const FILE_TOOLS = ['Read', 'Write', 'Edit', 'Glob', 'Grep'];

/** The folder and the claude arguments of one run. */
function setup(cond, dir) {
    const allowed = [...FILE_TOOLS];
    const denied = ['WebFetch', 'WebSearch', 'Bash(faustprobe:*)'];
    const argv = ['--setting-sources', 'project', '--strict-mcp-config'];
    if (cond !== 'bare') allowed.push('Bash(faust:*)', 'Bash(faust *)');
    if (cond === 'kit') {
        init({ dir, clients: ['claude'], skills: ['claude'] });
        // the server of this checkout, not the published package
        const mcp = { mcpServers: { faust: { command: process.execPath, args: [CLI] } } };
        fs.writeFileSync(path.join(dir, '.mcp.json'), JSON.stringify(mcp, null, 2) + '\n');
        fs.writeFileSync(path.join(dir, 'CLAUDE.md'), '@AGENTS.md\n');
        argv.push('--mcp-config', path.join(dir, '.mcp.json'));
        allowed.push('mcp__faust', 'Skill');
    }
    argv.push('--allowedTools', allowed.join(','), '--disallowedTools', denied.join(','));
    return argv;
}

function runClaude(argv, cwd, transcript, timeoutSec) {
    return new Promise((resolve) => {
        const out = fs.createWriteStream(transcript);
        const child = spawn('claude', argv, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
        let stderr = '';
        child.stdout.pipe(out);
        child.stderr.on('data', (d) => (stderr += d));
        const timer = setTimeout(() => child.kill('SIGTERM'), timeoutSec * 1000);
        child.on('close', (code, signal) => {
            clearTimeout(timer);
            out.end(() => resolve({ code, signal, stderr: stderr.slice(-2000) }));
        });
    });
}

/** Turns, cost, time and tool calls, from a stream-json transcript. */
function summarize(transcript) {
    const s = { turns: null, costUsd: null, durationSec: null, result: null, tools: {}, mcpServers: null, skills: null };
    for (const line of fs.readFileSync(transcript, 'utf8').split('\n')) {
        if (!line.trim()) continue;
        let ev;
        try { ev = JSON.parse(line); } catch (e) { continue; }
        if (ev.type === 'system' && ev.subtype === 'init') {
            s.mcpServers = (ev.mcp_servers || []).map((m) => `${m.name}:${m.status}`);
            s.skills = ev.skills ?? null;
        }
        if (ev.type === 'assistant') {
            for (const c of ev.message?.content || []) {
                if (c.type === 'tool_use') {
                    const key = c.name === 'Bash' ? `Bash:${String(c.input?.command || '').split(/\s+/)[0]}` : c.name;
                    s.tools[key] = (s.tools[key] || 0) + 1;
                }
            }
        }
        if (ev.type === 'result') {
            s.turns = ev.num_turns;
            s.costUsd = ev.total_cost_usd;
            s.durationSec = Math.round(ev.duration_ms / 100) / 10;
            s.result = ev.subtype;
            if (ev.is_error) s.error = String(ev.result || ev.subtype).slice(0, 500);
        }
    }
    return s;
}

function table(results, conditions) {
    const rows = ['| task | ' + conditions.join(' | ') + ' |', '| --- |' + conditions.map(() => ' --- |').join('')];
    for (const t of [...new Set(results.map((r) => r.task))]) {
        const cells = conditions.map((c) => {
            const rs = results.filter((r) => r.task === t && r.condition === c);
            return rs.map((r) => `${r.check.passed}/${r.check.total}${r.check.ok ? ' ✓' : ''} · ${r.run.turns ?? '?'} turns · $${(r.run.costUsd ?? 0).toFixed(2)}`).join('<br>') || '-';
        });
        rows.push(`| ${t} | ${cells.join(' | ')} |`);
    }
    const tot = conditions.map((c) => {
        const rs = results.filter((r) => r.condition === c);
        const ok = rs.filter((r) => r.check.ok).length;
        const checks = rs.reduce((n, r) => n + r.check.passed, 0), all = rs.reduce((n, r) => n + r.check.total, 0);
        const cost = rs.reduce((n, r) => n + (r.run.costUsd || 0), 0);
        return `${ok}/${rs.length} tasks, ${checks}/${all} checks, $${cost.toFixed(2)}`;
    });
    rows.push(`| **all** | ${tot.join(' | ')} |`);
    return rows.join('\n');
}

async function main() {
    const o = args();
    fs.mkdirSync(o.out, { recursive: true });
    const results = [];
    for (const taskId of o.tasks) {
        const task = TASKS.find((t) => t.id === taskId);
        if (!task) throw new Error(`unknown task ${taskId}`);
        for (const cond of o.conditions) {
            for (let rep = 1; rep <= o.reps; rep++) {
                const label = `${task.id}-${cond}-${rep}`;
                const dir = fs.mkdtempSync(path.join(os.tmpdir(), `faust-eval-${label}-`));
                const argv = ['-p', task.prompt + SUFFIX, '--output-format', 'stream-json', '--verbose', '--model', o.model,
                    '--max-budget-usd', String(o.budget), '--no-session-persistence', ...setup(cond, dir)];
                const runDir = path.join(o.out, label);
                fs.mkdirSync(runDir, { recursive: true });
                process.stderr.write(`${label}: running in ${dir}\n`);
                const exit = await runClaude(argv, dir, path.join(runDir, 'transcript.jsonl'), o.timeout);
                const run = { ...summarize(path.join(runDir, 'transcript.jsonl')), exit };
                if (run.error && /API Error|authentication|\/login|credit balance|rate limit/i.test(run.error)) {
                    throw new Error(`${label}: claude could not run, the evaluation stops: ${run.error}`);
                }
                const check = await checkFile(task.id, path.join(dir, task.file));
                for (const f of fs.readdirSync(dir)) if (/\.(dsp|lib)$/.test(f)) fs.copyFileSync(path.join(dir, f), path.join(runDir, f));
                fs.writeFileSync(path.join(runDir, 'check.json'), JSON.stringify(check, null, 2));
                results.push({ task: task.id, condition: cond, rep, dir, run, check });
                process.stderr.write(`${label}: ${check.passed}/${check.total} checks, ${run.turns} turns, $${(run.costUsd ?? 0).toFixed(3)}, ${run.durationSec}s\n`);
                fs.writeFileSync(path.join(o.out, 'results.json'), JSON.stringify({ options: o, results }, null, 2));
            }
        }
    }
    const md = `# Faust agent kit evaluation\n\nModel ${o.model}, ${o.reps} run(s) per task and condition, ${new Date().toISOString().slice(0, 10)}.\n\n${table(results, o.conditions)}\n`;
    fs.writeFileSync(path.join(o.out, 'summary.md'), md);
    console.log(md);
}

main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});
