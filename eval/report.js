// The summary table of an evaluation, shared by run.js and recheck.js.

export function table(results, conditions) {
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

export function summary(o, results) {
    return `# Faust agent kit evaluation\n\nModel ${o.model}, ${o.reps} run(s) per task and condition, ${new Date().toISOString().slice(0, 10)}.\n\n${table(results, o.conditions)}\n`;
}
