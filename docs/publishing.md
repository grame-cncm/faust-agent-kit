# Publishing the kit: MCP registry and Claude plugin directory

Where the kit is published, what was done on 12 December 2026, what is still pending, and what to
do with each possible answer.

## Status

| Channel | What | Status |
| :--- | :--- | :--- |
| npm | `@grame/faust-mcp` 0.3.0 | published |
| MCP registry | `io.github.grame-cncm/faust` 0.3.0, from [`server.json`](../server.json) | published, active |
| Marketplace of this repository | plugin `faust@grame` (skills and MCP server), [`.claude-plugin/`](../.claude-plugin/) | live: `/plugin marketplace add grame-cncm/faust-agent-kit` |
| Claude plugin directory | plugin `faust` from [`plugin/`](../plugin/), the three skills only | submitted, refused by directory policy, **appeal pending** |
| Verified organization | grame-cncm in the Claude plugin directory | **request pending** |

## MCP registry

The registry lists the server; it runs nothing. The entry is `server.json` at the root: name
`io.github.grame-cncm/faust`, the npm package `@grame/faust-mcp` over stdio, and the repository's
GitHub id. The registry accepts it only if the npm package of that version carries
`"mcpName": "io.github.grame-cncm/faust"` in its `package.json`.

Publishing under `io.github.grame-cncm/` needs an **Owner** of the GitHub organization, and a
login that can read that role. The interactive `mcp-publisher login github` cannot: it grants only
the personal namespace (`io.github.<user>/*`) and the publication fails with a 403
([registry issue #1468](https://github.com/modelcontextprotocol/registry/issues/1468)). Two ways
work:

- by hand: `mcp-publisher login github --token TOKEN` with a classic GitHub token that has only the
  `read:org` scope and a short expiry (delete it afterwards), then `mcp-publisher publish`;
- from GitHub Actions: [`.github/workflows/publish-mcp.yml`](../.github/workflows/publish-mcp.yml)
  runs on a tag `vX.Y.Z` (or by hand), checks that the tag, `server.json` and `package.json` agree
  and that npm already serves that version, then signs in with GitHub OIDC and publishes. It does
  not publish to npm: do that first.

The OIDC login grants the whole namespace `io.github.grame-cncm/*`, not only this server, to any
run of the workflow: whoever can push a tag or run it by hand could publish or overwrite any
`io.github.grame-cncm/...` entry. The job therefore runs in the environment `mcp-registry-publish`
(Settings, Environments), created on 12 December 2026 with two rules: it runs only for tags
`v*`, and it waits for a required reviewer (Stéphane Letz; self-review allowed) to approve each
run in the Actions tab. Add or change reviewers there.

## Claude plugin directory

The directory is managed at <https://claude.ai/directory/manage> (Submissions), with the account
of the GRAME organization on claude.ai. Its rules are in the developer documentation:
[publish](https://claude.com/docs/directory/publish) and the
[pre-submission checklist](https://claude.com/docs/plugins/pre-submission-checklist).

### Why a separate `plugin/` folder

The whole repository cannot be submitted while grame-cncm is not a **Verified organization**: the
directory then refuses MCP servers that run on the user's machine (our `npx` server), scripts
(`eval/`, `packages/`), and fields it does not know in a `package.json` (`mcpName`). The folder
`plugin/` holds a plugin `faust` with the skills only: its manifest, a square icon (the orange
Faust logo, 1024 px), the license, a README that says what data leaves the machine, and a copy of
`skills/`. The skills are edited in `skills/` only; `node packages/faust-mcp/scripts/sync-skills.js`
(also run by `npm publish`) copies them into `plugin/skills` and into the npm package.

### What happened

1. The directory's validation of `plugin/` passed (7 checks), with two warnings: the `icon` field
   (read by the directory only) and a "download-and-run command" in `skills/faust-dsp/SKILL.md`
   (the `npx -y @grame/faust-mcp ...` command lines).
2. The submission was sent: commit `beddf42`, branch `main`, path `plugin`, auto-publish on. Data
   handling answers: no personal data; data sent elsewhere, listed in the README (the remote
   compilation service described by `faust-export`, only with the user's agreement); retention
   under 30 days; not intended for users under 18.
3. The security scan passed, but the directory policy refused the version: **"Needs a person's
   approval"** (`AUTO_REFUSED`), the rule for plugins that send data elsewhere or run a
   little-known package. The likely causes are the unpinned `npx` commands and the remote
   compilation passage.
4. **Appeal CASE-6012C2EA** was sent: reason "This isn't a violation". It says that the plugin is
   Markdown only, that `@grame/faust-mcp` is GRAME's own package, compiled to WebAssembly, with no
   network access, run only with the user's approval, that the remote compilation is opt-in, and
   it offers to pin the commands to `@grame/faust-mcp@0.3.0`.
5. **Verified request CASE-50FEF379** was sent, after proving the domain `grame.fr`: legal name
   "GRAME - Centre national de création musicale", site <https://www.grame.fr>.

The domain proof is a DNS TXT record on `grame.fr` itself (host `@`), added in the IONOS console:
`anthropic-directory-verification=70701b4d238408f8a754dd10a5d76820`. **Keep it**: the directory
may check the domain again.

### What to watch

Both cases are decided by a person at Anthropic, with no announced delay. Replies appear only on
the case pages: open <https://claude.ai/directory/manage/help> (Help and appeals) from time to
time; the filter "Needs reply" shows a case that waits for an answer. The plugin's own page
(Submissions, Faust) shows the state of the version: Needs changes, In review, Live.

**While the appeal is pending, do not push changes to `skills/` or `plugin/` on `main`.** The
directory reads `main` about every 6 hours; a new version of the plugin closes the appeal, unless
it is refused for the same reason.

Without news after two or three weeks: write to <directory@anthropic.com> with the plugin name
(Faust), the organization (GRAME, grame-cncm) and the case numbers.

### What to do with each answer

**Appeal accepted.** The version is usually published. With auto-publish on, a later version that
passes its checks can go live without selecting Publish, or wait for an Anthropic reviewer. To have pushes picked up in minutes rather than
6 hours, connect the Claude GitHub App on the plugin's page.

**The reviewer asks to pin the package, or to remove the download commands.** Pin every command
of the skills to the published version (`npx -y @grame/faust-mcp@0.3.0 ...`; in `skills/` only),
run `sync-skills.js`, commit `skills/` and `plugin/skills`, push, and answer on the case page. If
the directory still refuses, the other way is to replace the command lines by a pointer to the
package's install instructions (<https://www.npmjs.com/package/@grame/faust-mcp>), keeping the
MCP tools as the main path.

**Appeal refused.** A refusal upheld on appeal counts against the Verified request for 12 months.
Read the reason, change the skills accordingly (the two candidates above, and the passage on
remote compilation in `faust-export`), push, and submit again from the plugin's page
("Submit latest version").

**Verified status granted.** The plugin of the directory can then carry the MCP server:

- add to `plugin/.claude-plugin/plugin.json` the same `mcpServers` entry as the root plugin
  (`npx -y @grame/faust-mcp@X.Y.Z`, an exact version, never `@latest`);
- the directory also expects a lockfile for a pinned `npx` launch (a warning so far): follow its
  report;
- validate again from the plugin's page before pushing to `main`; a pinned launcher can still be
  held for a reviewer;
- update the README of `plugin/` (the server runs on the user's machine, needs Node.js 18) and the
  "Contents" row of the main README.

**Verified status refused.** Keep the skills-only plugin; the server stays available through the
MCP registry, npm and the marketplace of this repository.

## Releasing a new version

The version number appears in `packages/faust-mcp/package.json`, `server.json` (twice),
`.claude-plugin/plugin.json` (twice), the `metadata.version` of each skill,
`plugin/.claude-plugin/plugin.json`, and the README pins. Then, in this order:

1. `cd packages/faust-mcp && npm test && npm publish` (copies the skills too);
2. commit, including `plugin/skills`, and push;
3. `git tag vX.Y.Z && git push origin vX.Y.Z`: the workflow publishes `server.json` to the MCP
   registry;
4. the plugin directory picks up the new commit of `plugin/` by itself (about every 6 hours) and
   scans it; with auto-publish on, a version that passes can go live or wait for a reviewer.
