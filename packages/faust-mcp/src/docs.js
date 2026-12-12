// The Faust documentation for agents, read from the llms.txt files of the Faust sites:
// list the pages, search the sections, read a page or one of its sections in Markdown.
// Fetched pages are cached for a day in the temporary folder; a stale copy is used offline.

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { createHash } from 'crypto';

export const SITES = {
    faustdoc: { base: 'https://faustdoc.grame.fr', about: 'manual, tutorials, examples' },
    faust: { base: 'https://faust.grame.fr', about: 'project, downloads, community, projects that use Faust, publications' }
};
const ALLOWED = /^https:\/\/(faustdoc\.grame\.fr|faust\.grame\.fr|faustlibraries\.grame\.fr|raw\.githubusercontent\.com\/grame-cncm)\//;
const CACHE_DIR = path.join(os.tmpdir(), 'faust-mcp-cache');
const TTL = 24 * 3600 * 1000;
const memory = new Map();

async function fetchText(url) {
    if (!ALLOWED.test(url)) throw new Error(`not a Faust documentation address: ${url}`);
    if (memory.has(url)) return memory.get(url);
    const file = path.join(CACHE_DIR, createHash('sha1').update(url).digest('hex'));
    let stale = null;
    try {
        const st = fs.statSync(file);
        stale = fs.readFileSync(file, 'utf8');
        if (Date.now() - st.mtimeMs < TTL) {
            memory.set(url, stale);
            return stale;
        }
    } catch (e) { /* not cached */ }
    try {
        const res = await fetch(url, { signal: AbortSignal.timeout(20000), headers: { 'user-agent': 'faust-mcp' } });
        if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
        const text = await res.text();
        try {
            fs.mkdirSync(CACHE_DIR, { recursive: true });
            fs.writeFileSync(file, text);
        } catch (e) { /* cache is optional */ }
        memory.set(url, text);
        return text;
    } catch (e) {
        if (stale !== null) return stale;
        throw e;
    }
}

/** Pages listed by a site's llms.txt, grouped by section. */
export async function listPages(site = 'faustdoc') {
    const s = SITES[site];
    if (!s) throw new Error(`unknown site "${site}": ${Object.keys(SITES).join(', ')}`);
    const text = await fetchText(`${s.base}/llms.txt`);
    const sections = [];
    let cur = null;
    for (const line of text.split('\n')) {
        const h = line.match(/^## (.+)/);
        if (h) { cur = { section: h[1].trim(), pages: [] }; sections.push(cur); continue; }
        const m = line.match(/^- \[([^\]]+)\]\(([^)]+)\)(?::\s*(.*))?/);
        if (m && cur) cur.pages.push({ title: m[1], url: m[2], note: m[3] || undefined });
    }
    const summary = (text.match(/^> (.+)$/m) || [])[1];
    return { site, url: `${s.base}/llms.txt`, summary, sections };
}

/** Splits Markdown into sections at its headings (not inside code blocks). */
function sections(md) {
    const out = [];
    let cur = { heading: '', level: 0, lines: [] };
    let fence = false;
    for (const line of md.split('\n')) {
        if (/^\s*(```|~~~)/.test(line)) fence = !fence;
        const h = !fence && line.match(/^(#{1,4})\s+(.+?)\s*#*$/);
        if (h) {
            if (cur.lines.join('').trim() || cur.heading) out.push(cur);
            cur = { heading: h[2], level: h[1].length, lines: [line] };
        } else cur.lines.push(line);
    }
    out.push(cur);
    return out.map((s) => ({ heading: s.heading, level: s.level, text: s.lines.join('\n').trim() }));
}

/** The pages of a site's llms-full.txt: url, title, sections. */
async function fullPages(site) {
    const text = await fetchText(`${SITES[site].base}/llms-full.txt`);
    return text.split(/\n---\n\nSource: /).slice(1).map((chunk) => {
        const nl = chunk.indexOf('\n');
        const url = chunk.slice(0, nl).trim();
        const body = chunk.slice(nl + 1).trim();
        const title = (body.match(/^# (.+)$/m) || [])[1] || url;
        return { url, title, sections: sections(body) };
    });
}

const words = (s) => String(s || '').toLowerCase().match(/[a-z0-9_.]+/g) || [];

/** Searches the sections of the documentation by words; returns the best sections with an excerpt. */
export async function searchDocs({ query, site = 'faustdoc', limit = 5, excerpt = 1500 }) {
    // a light stem: "recursion" also finds "recursive", "operator" "operation"
    const q = [...new Set(words(query))].filter((w) => w.length > 1)
        .map((w) => ({ w, stem: w.length > 6 ? w.slice(0, Math.max(6, w.length - 3)) : w }));
    if (!q.length) throw new Error('give words to search for');
    let hits = await collect(q, Math.ceil(q.length * 0.67));
    if (!hits.length && q.length > 1) hits = await collect(q, 1); // then any section with one of the words
    hits.sort((a, b) => b.score - a.score);
    return {
        query,
        total: hits.length,
        results: hits.slice(0, limit).map(({ page, sec }) => ({
            page: page.title,
            url: page.url,
            section: sec.heading || null,
            excerpt: sec.text.length > excerpt ? sec.text.slice(0, excerpt) + '\n[...]' : sec.text
        })),
        hint: 'read a whole section with docs {page: url, section: heading}'
    };

    async function collect(q, need) {
    const sites = site === 'all' ? Object.keys(SITES) : [site];
    const hits = [];
    for (const st of sites) {
        if (!SITES[st]) throw new Error(`unknown site "${st}": ${Object.keys(SITES).join(', ')}, all`);
        for (const page of await fullPages(st)) {
            const title = words(page.title);
            for (const sec of page.sections) {
                const head = words(sec.heading);
                const body = words(sec.text);
                let score = 0, matched = 0;
                for (const { w, stem } of q) {
                    const headExact = head.includes(w);
                    const inHead = headExact || head.some((x) => x.startsWith(stem));
                    const exact = body.filter((x) => x === w).length;
                    const near = body.filter((x) => x !== w && x.startsWith(stem)).length;
                    if (inHead || exact || near) matched++;
                    score += (headExact ? 8 : inHead ? 5 : 0) + (title.some((x) => x.startsWith(stem)) ? 2 : 0)
                        + 2 * Math.log2(1 + exact) + Math.log2(1 + near);
                }
                if (matched < need) continue;
                score += matched * 3 - Math.log10(10 + sec.text.length);
                hits.push({ score, page, sec });
            }
        }
    }
    return hits;
  }
}

function resolvePage(page) {
    if (/^https?:\/\//.test(page)) {
        let u = page.replace(/^http:/, 'https:').replace(/#.*$/, '');
        if (/^https:\/\/(faustdoc|faust)\.grame\.fr\//.test(u) && !u.endsWith('.md') && !u.endsWith('.txt')) {
            u = u.replace(/\/?$/, '/') + 'index.md';
        }
        return u;
    }
    const p = page.replace(/^\/+/, '').replace(/#.*$/, '');
    if (!p || p === 'index.md') return `${SITES.faustdoc.base}/index.md`;
    if (p.endsWith('.md')) return `${SITES.faustdoc.base}/${p}`;
    return `${SITES.faustdoc.base}/${p.replace(/\/?$/, '/')}index.md`;
}

/** A page in Markdown, or one of its sections; long pages give their outline first. */
export async function readDoc({ page, section, maxChars = 30000 }) {
    const url = resolvePage(page);
    const md = await fetchText(url);
    const secs = sections(md);
    if (section) {
        const want = String(section).toLowerCase();
        const i = secs.findIndex((s) => s.heading.toLowerCase() === want);
        const j = i >= 0 ? i : secs.findIndex((s) => s.heading.toLowerCase().includes(want));
        if (j < 0) return { ok: false, url, error: `no section "${section}"`, outline: secs.filter((s) => s.heading).map((s) => s.heading) };
        // the section with its subsections
        const parts = [secs[j].text];
        for (let k = j + 1; k < secs.length && secs[k].level > secs[j].level; k++) parts.push(secs[k].text);
        const text = parts.join('\n\n');
        return { ok: true, url, section: secs[j].heading, text: text.slice(0, maxChars), truncated: text.length > maxChars };
    }
    if (md.length <= maxChars) return { ok: true, url, text: md };
    return {
        ok: true, url, truncated: true,
        outline: secs.filter((s) => s.heading && s.level <= 3).map((s) => '#'.repeat(s.level) + ' ' + s.heading),
        text: md.slice(0, maxChars),
        hint: `the page has ${md.length} characters: ask for one section`
    };
}

/** One entry point for the docs tool. */
export async function docs({ query, page, section, site = 'faustdoc', limit, maxChars }) {
    try {
        if (page) return await readDoc({ page, section, maxChars });
        if (query) return { ok: true, ...(await searchDocs({ query, site, limit })) };
        return { ok: true, ...(await listPages(site === 'all' ? 'faustdoc' : site)) };
    } catch (e) {
        return { ok: false, error: String((e && e.message) || e) };
    }
}
