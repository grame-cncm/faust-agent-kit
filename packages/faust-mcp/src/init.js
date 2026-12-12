// faust-mcp init: sets up a Faust project for coding agents.
// - AGENTS.md: a section on checking Faust code (replaced in place on a new run);
// - MCP configuration of the faust server for the chosen clients (merged, never overwritten);
// - the skills of the kit, in .claude/skills/ and .agents/skills/ (existing ones kept).
// Nothing is written with dryRun; a file that exists is changed only as described above.

import * as fs from 'fs';
import * as path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const VERSION = require('../package.json').version;
const HERE = path.dirname(new URL(import.meta.url).pathname);
const START = '<!-- faust-agent-kit:start -->';
const END = '<!-- faust-agent-kit:end -->';

export const CLIENTS = {
    claude: { file: '.mcp.json', key: 'mcpServers', entry: (args) => ({ command: 'npx', args }) },
    cursor: { file: '.cursor/mcp.json', key: 'mcpServers', entry: (args) => ({ command: 'npx', args }) },
    vscode: { file: '.vscode/mcp.json', key: 'servers', entry: (args) => ({ type: 'stdio', command: 'npx', args }) }
};
export const SKILL_DIRS = { claude: '.claude/skills', agents: '.agents/skills' };

function skillsSource() {
    for (const d of [path.join(HERE, '..', 'skills'), path.join(HERE, '..', '..', '..', 'skills')]) {
        if (fs.existsSync(d)) return d;
    }
    return null;
}

function agentsSection(pkg) {
    return `${START}
## Faust

This project contains Faust DSP code (\`.dsp\`, \`.lib\`). Check every change to it with the Faust
tools of the \`faust\` MCP server when it is available, else with the command line (JSON output,
exit status 1 on failure; no native Faust install needed):

\`\`\`sh
npx -y ${pkg} compile FILE.dsp                     # errors, inputs, outputs, controls
npx -y ${pkg} render FILE.dsp --param gate=1       # offline render: level, NaN, clipping, pitch, decay
npx -y ${pkg} render FILE.dsp --input impulse      # effects: impulse, noise, sine:FREQ or a .wav
npx -y ${pkg} response FILE.dsp --param fc=1000    # frequency response of a filter or equalizer
npx -y ${pkg} lib-search WORDS                     # find a library function
npx -y ${pkg} lib-symbol fi.lowpass                # its arguments, signal counts and license
npx -y ${pkg} docs WORDS                           # the Faust manual
\`\`\`

- Never leave Faust code that does not compile.
- After a change, render it: no non-finite samples, peak below 1, expected level and pitch.
- Look up library functions instead of guessing their arguments; some are GPL or AGPL
  (\`lib-symbol\` gives the license of each one).
- The \`faust-dsp\` skill gives the write, compile, render, fix loop and the common mistakes.
${END}
`;
}

function readJson(file) {
    try {
        return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
        if (e.code === 'ENOENT') return null;
        throw new Error(`${file} is not valid JSON: ${e.message}`);
    }
}

function copyDir(src, dst, dryRun) {
    for (const f of fs.readdirSync(src, { withFileTypes: true })) {
        const s = path.join(src, f.name), d = path.join(dst, f.name);
        if (f.isDirectory()) copyDir(s, d, dryRun);
        else if (!dryRun) {
            fs.mkdirSync(dst, { recursive: true });
            fs.copyFileSync(s, d);
        }
    }
}

/**
 * dir: project folder; clients: subset of CLIENTS (default ['claude']); skills: subset of
 * SKILL_DIRS (default both); version: pinned server version; force: replace an existing faust
 * server entry and existing skills; dryRun: report without writing.
 */
export function init({ dir = '.', clients = ['claude'], skills = ['claude', 'agents'], version = VERSION, force = false, dryRun = false } = {}) {
    const root = path.resolve(dir);
    if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) return { ok: false, error: `not a folder: ${root}` };
    const pkg = `@grame/faust-mcp@${version}`;
    const actions = [];
    const act = (file, what) => actions.push({ file: path.relative(root, file) || '.', action: what });

    // AGENTS.md
    const agents = path.join(root, 'AGENTS.md');
    const section = agentsSection(pkg);
    if (fs.existsSync(agents)) {
        const text = fs.readFileSync(agents, 'utf8');
        const i = text.indexOf(START), j = text.indexOf(END);
        let next;
        if (i >= 0 && j > i) next = text.slice(0, i) + section.trimEnd() + text.slice(j + END.length);
        else next = text.replace(/\s*$/, '\n\n') + section;
        if (next === text) act(agents, 'unchanged');
        else {
            if (!dryRun) fs.writeFileSync(agents, next);
            act(agents, i >= 0 ? 'section updated' : 'section added');
        }
    } else {
        if (!dryRun) fs.writeFileSync(agents, `# Agent instructions\n\n${section}`);
        act(agents, 'created');
    }
    const claudeMd = ['CLAUDE.md', '.claude/CLAUDE.md'].map((f) => path.join(root, f)).find((f) => fs.existsSync(f));
    const notes = [];
    if (claudeMd && !/@AGENTS\.md/.test(fs.readFileSync(claudeMd, 'utf8'))) {
        notes.push(`${path.relative(root, claudeMd)} exists and does not import AGENTS.md: Claude Code then reads only CLAUDE.md. Add a line "@AGENTS.md" to it.`);
    }

    // MCP configuration
    for (const c of clients) {
        const spec = CLIENTS[c];
        if (!spec) return { ok: false, error: `unknown client "${c}": ${Object.keys(CLIENTS).join(', ')}` };
        const file = path.join(root, spec.file);
        const existed = fs.existsSync(file);
        const conf = readJson(file) || {};
        conf[spec.key] = conf[spec.key] || {};
        const entry = spec.entry(['-y', pkg]);
        const old = conf[spec.key].faust;
        if (old && !force) {
            act(file, JSON.stringify(old) === JSON.stringify(entry) ? 'unchanged' : 'kept (a faust server is already configured: --force replaces it)');
            continue;
        }
        conf[spec.key].faust = entry;
        if (!dryRun) {
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, JSON.stringify(conf, null, 2) + '\n');
        }
        act(file, old ? 'faust server replaced' : existed ? 'faust server added' : 'created');
    }

    // skills
    const src = skillsSource();
    if (!src) notes.push('the skills were not found in the package');
    else {
        for (const k of skills) {
            const base = SKILL_DIRS[k];
            if (!base) return { ok: false, error: `unknown skills folder "${k}": ${Object.keys(SKILL_DIRS).join(', ')}` };
            for (const name of fs.readdirSync(src)) {
                if (!fs.existsSync(path.join(src, name, 'SKILL.md'))) continue;
                const dst = path.join(root, base, name);
                if (fs.existsSync(dst) && !force) { act(dst, 'kept (exists: --force replaces it)'); continue; }
                if (!dryRun && fs.existsSync(dst)) fs.rmSync(dst, { recursive: true });
                copyDir(path.join(src, name), dst, dryRun);
                act(dst, 'skill copied');
            }
        }
    }
    return { ok: true, dir: root, dryRun, server: pkg, actions, notes };
}
