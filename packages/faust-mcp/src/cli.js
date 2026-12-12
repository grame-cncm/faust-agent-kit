#!/usr/bin/env node
// faust-mcp: MCP server (no arguments, or "serve") and command line (JSON on stdout).

import * as fs from 'fs';
import { tools } from './tools.js';

const HELP = `faust-mcp: Faust for coding agents (built on faustwasm, no native Faust needed)

  faust-mcp                          MCP server on stdio (when stdin is not a terminal)
  faust-mcp serve                    MCP server on stdio
  faust-mcp compile FILE|-           compile; errors, io, controls       [--args "..."]
  faust-mcp render FILE|-            render offline and measure
        [--param NAME=VALUE]... [--input none|impulse|noise|sine:FREQ|FILE.wav]
        [--seconds S] [--sr RATE] [--wav OUT.wav] [--samples N]
  faust-mcp diagram FILE|-           SVG block diagrams                   [--out DIR]
  faust-mcp lib-search WORDS...      search the libraries   [--module fi] [--inputs N] [--outputs N] [--limit N]
  faust-mcp lib-symbol NAME          documentation of a function          [--no-source]
  faust-mcp lib-modules              library modules
  faust-mcp version

FILE "-" reads the program from stdin; -e "CODE" gives it inline.
Output: JSON. Exit status 1 when the result has "ok": false.`;

function parse(argv) {
    const pos = [], opt = { params: {} };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        const val = () => {
            if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
            return argv[++i];
        };
        switch (a) {
            case '--args': opt.args = val(); break;
            case '-e': case '--code': opt.code = val(); break;
            case '--param': case '-p': {
                const [k, v] = val().split('=');
                if (v === undefined || Number.isNaN(Number(v))) throw new Error(`--param wants NAME=NUMBER, got "${argv[i]}"`);
                opt.params[k] = Number(v);
                break;
            }
            case '--input': opt.input = val(); break;
            case '--seconds': opt.seconds = Number(val()); break;
            case '--sr': opt.sampleRate = Number(val()); break;
            case '--wav': opt.wav = val(); break;
            case '--samples': opt.keepSamples = Number(val()); break;
            case '--out': opt.outDir = val(); break;
            case '--module': opt.module = val(); break;
            case '--inputs': opt.inputs = Number(val()); break;
            case '--outputs': opt.outputs = Number(val()); break;
            case '--limit': opt.limit = Number(val()); break;
            case '--no-source': opt.source = false; break;
            case '-h': case '--help': opt.help = true; break;
            default:
                if (a.startsWith('--')) throw new Error(`unknown option ${a}`);
                pos.push(a);
        }
    }
    return { pos, opt };
}

async function main() {
    const argv = process.argv.slice(2);
    if (argv[0] === 'serve' || (!argv.length && !process.stdin.isTTY)) {
        const { startServer } = await import('./server.js');
        return startServer();
    }
    const { pos, opt } = parse(argv);
    const cmd = pos.shift();
    if (!cmd || opt.help) {
        console.log(HELP);
        return;
    }
    const name = cmd.replace(/-/g, '_');
    const tool = tools.find((t) => t.name === name);
    if (!tool) throw new Error(`unknown command "${cmd}" (faust-mcp --help)`);
    const input = { ...opt };
    if (!Object.keys(input.params).length) delete input.params;
    delete input.help;
    if (['compile', 'render', 'diagram'].includes(name) && !input.code) {
        const f = pos[0];
        if (!f) throw new Error(`${cmd}: give a .dsp file, "-" for stdin, or -e "CODE"`);
        if (f === '-') input.code = fs.readFileSync(0, 'utf8');
        else input.file = f;
    }
    if (name === 'lib_search') input.query = pos.join(' ');
    if (name === 'lib_symbol') input.name = pos[0];
    const result = await tool.run(input);
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    if (result && result.ok === false) process.exitCode = 1;
}

main().catch((e) => {
    process.stdout.write(JSON.stringify({ ok: false, error: String((e && e.message) || e) }, null, 2) + '\n');
    process.exitCode = 1;
});
