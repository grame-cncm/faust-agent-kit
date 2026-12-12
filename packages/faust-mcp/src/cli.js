#!/usr/bin/env node
// faust-mcp: MCP server (no arguments, or "serve") and command line (JSON on stdout).

import * as fs from 'fs';
import { tools } from './tools.js';

const HELP = `faust-mcp: Faust for coding agents (built on faustwasm, no native Faust needed)

  faust-mcp                          MCP server on stdio (when stdin is not a terminal)
  faust-mcp serve                    MCP server on stdio
  faust-mcp compile FILE|-           compile; errors, io, controls       [--args "..."]
  faust-mcp render FILE|-            render offline and measure (faustprobe)
        [--param NAME=VALUE]... [--input none|impulse[:CH]|noise[:SEED]|dc|sine:HZ|FILE.wav]
        [--seconds S | --frames N] [--sr RATE] [--skip N] [--double] [--at FRAME NAME=VALUE]...
        [--nvoices N --note PITCH[:VEL]@ON[..OFF]... --chord P1,P2[:VEL]@ON[..OFF]...]
        [--describe lufs,true-peak,attack,decay:30,...] [--wav OUT.wav] [--samples N]
  faust-mcp response FILE|-          frequency response of a linear program
        [--param NAME=VALUE]... [--points N] [--fmin HZ] [--fmax HZ] [--frames N] [--settle N]
        [--input CHANNEL] [--sr RATE] [--double]
  faust-mcp sweep FILE|-             one render per point, reduced    [--sweep NAME=V1,V2,...]...
        [--points-file CSV] [--reduce rms|peak|energy|dc|f0|sfdr|thd] [--f0 HZ] + render options
  faust-mcp compare FILE|- --other FILE2   compare two programs sample by sample
        [--set-a NAME=V] [--set-b NAME=V] [--tolerance ABS] [--rel-tolerance REL] + render options
  faust-mcp probe FILE|- -- ARGS...  run the faustprobe command line   [--out DIR]
  faust-mcp generate FILE|-          code for a backend of the wasm compiler  [--lang cmajor|wast] [-o FILE]
  faust-mcp diagram FILE|-           SVG block diagrams                   [--out DIR]
  faust-mcp lib-search WORDS...      search the libraries   [--module fi] [--inputs N] [--outputs N] [--commercial] [--limit N]
  faust-mcp lib-symbol NAME          documentation of a function          [--no-source]
  faust-mcp lib-modules              library modules
  faust-mcp docs [WORDS...]          the Faust documentation: search, or list the pages
        [--page PATH|URL] [--section HEADING] [--site faustdoc|faust|all] [--limit N]
  faust-mcp init [DIR]               set up a Faust project for agents: AGENTS.md section, MCP
        configuration, skills      [--clients claude,cursor,vscode] [--skills claude,agents]
        [--force] [--dry-run]
  faust-mcp version

FILE "-" reads the program from stdin; -e "CODE" gives it inline.
Output: JSON. Exit status 1 when the result has "ok": false.`;

function parse(argv) {
    const pos = [], opt = { params: {} };
    const assign = (text, flag) => {
        const i = text.lastIndexOf('=');
        const k = text.slice(0, i), v = Number(text.slice(i + 1));
        if (i <= 0 || Number.isNaN(v)) throw new Error(`${flag} wants NAME=NUMBER, got "${text}"`);
        return [k, v];
    };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--') {
            opt.args = argv.slice(i + 1);
            break;
        }
        const val = () => {
            if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
            return argv[++i];
        };
        switch (a) {
            case '--args': opt.args = val(); break;
            case '-e': case '--code': opt.code = val(); break;
            case '--param': case '-p': {
                const [k, v] = assign(val(), a);
                opt.params[k] = v;
                break;
            }
            case '--set-a': case '--set-b': {
                const [k, v] = assign(val(), a);
                const key = a === '--set-a' ? 'paramsA' : 'paramsB';
                (opt[key] ||= {})[k] = v;
                break;
            }
            case '--at': {
                const frame = Number(val());
                const [k, v] = assign(val(), a);
                (opt.at ||= []).push({ frame, param: k, value: v });
                break;
            }
            case '--sweep': {
                const t = val();
                const i2 = t.indexOf('=');
                (opt.sweep ||= {})[t.slice(0, i2)] = t.slice(i2 + 1).split(',').map(Number);
                break;
            }
            case '--points-file': opt.points = fs.readFileSync(val(), 'utf8'); break;
            case '--reduce': opt.reduce = val(); break;
            case '--f0': opt.f0 = Number(val()); break;
            case '--other': opt.otherFile = val(); break;
            case '--tolerance': opt.tolerance = Number(val()); break;
            case '--rel-tolerance': opt.relTolerance = Number(val()); break;
            case '--nvoices': opt.nvoices = Number(val()); break;
            case '--note': (opt.notes ||= []).push(val()); break;
            case '--chord': (opt.chords ||= []).push(val()); break;
            case '--describe': opt.describe = val().split(',').filter(Boolean); break;
            case '--skip': opt.skip = Number(val()); break;
            case '--double': opt.double = true; break;
            case '--input': opt.input = val(); break;
            case '--points': opt.points = Number(val()); break; // response
            case '--fmin': opt.fmin = Number(val()); break;
            case '--fmax': opt.fmax = Number(val()); break;
            case '--frames': opt.frames = Number(val()); break;
            case '--settle': opt.settle = Number(val()); break;
            case '--seconds': opt.seconds = Number(val()); break;
            case '--sr': opt.sampleRate = Number(val()); break;
            case '--wav': opt.wav = val(); break;
            case '--samples': opt.keepSamples = Number(val()); break;
            case '--out': opt.outDir = val(); break;
            case '--lang': opt.lang = val(); break;
            case '-o': opt.outFile = val(); break;
            case '--module': opt.module = val(); break;
            case '--inputs': opt.inputs = Number(val()); break;
            case '--outputs': opt.outputs = Number(val()); break;
            case '--limit': opt.limit = Number(val()); break;
            case '--no-source': opt.source = false; break;
            case '--page': opt.page = val(); break;
            case '--section': opt.section = val(); break;
            case '--site': opt.site = val(); break;
            case '--clients': opt.clients = val().split(',').filter(Boolean); break;
            case '--skills': opt.skills = val().split(',').filter(Boolean); break;
            case '--force': opt.force = true; break;
            case '--commercial': opt.commercial = true; break;
            case '--dry-run': opt.dryRun = true; break;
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
    if (cmd === 'init') {
        const { init } = await import('./init.js');
        const result = init({ ...opt, params: undefined, dir: pos[0] || '.' });
        process.stdout.write(JSON.stringify(result, null, 2) + '\n');
        if (!result.ok) process.exitCode = 1;
        return;
    }
    const name = cmd.replace(/-/g, '_');
    const tool = tools.find((t) => t.name === name);
    if (!tool) throw new Error(`unknown command "${cmd}" (faust-mcp --help)`);
    const input = { ...opt };
    if (!Object.keys(input.params).length) delete input.params;
    delete input.help;
    if (['compile', 'render', 'response', 'sweep', 'compare', 'probe', 'diagram', 'generate'].includes(name) && !input.code) {
        const f = pos[0];
        if (!f) throw new Error(`${cmd}: give a .dsp file, "-" for stdin, or -e "CODE"`);
        if (f === '-') input.code = fs.readFileSync(0, 'utf8');
        else input.file = f;
    }
    if (name === 'response' && input.input !== undefined) input.input = Number(input.input);
    if (name === 'response' && input.points !== undefined) input.points = Number(input.points);
    if (name === 'probe' && !input.args) throw new Error('probe: give the faustprobe arguments after --, e.g. faust-mcp probe f.dsp -- --check all');
    if (name === 'lib_search') input.query = pos.join(' ');
    if (name === 'lib_symbol') input.name = pos[0];
    if (name === 'docs' && pos.length) input.query = pos.join(' ');
    const result = await tool.run(input);
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    if (result && result.ok === false) process.exitCode = 1;
}

main().catch((e) => {
    process.stdout.write(JSON.stringify({ ok: false, error: String((e && e.message) || e) }, null, 2) + '\n');
    process.exitCode = 1;
});
