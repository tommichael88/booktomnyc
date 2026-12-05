#!/usr/bin/env node
/**
 * work_queue.js -- the agent's view of GitHub Issues, over the REST API (stdlib only; shells out to `gh api`).
 *
 * WHY THIS EXISTS. GitHub Issues are the one backlog. `gh issue list` is the native query, but it uses GraphQL, which Claude Code sessions cannot reach
 * (HTTP 403); `gh api repos/.../issues` (REST) works everywhere. This is the smallest wrapper over that, plus two views GitHub does not give in one command.
 * It creates nothing, writes no file and keeps no state: every answer is derived from GitHub at the moment it is asked.
 *
 *   node test_harness/tools/work_queue.js                      open Issues grouped by kind (the current-work query a new session starts with)
 *   node test_harness/tools/work_queue.js --kind customer-defect [--json]
 *   node test_harness/tools/work_queue.js refs                         online: every accounting mapping and `issue:n` citation exists, is the right kind of item, and an active one is open
 *   node test_harness/tools/work_queue.js history --since 2026-11-01   merged PRs, and commits pushed to main without one, since a date (the on-demand chronology; replaces appending to TIMELINE.md)
 *   node test_harness/tools/work_queue.js history --since 2026-11-01 --lessons   the learnings: closed-unmerged PRs and why, lesson/reversal Issues, recorded decisions, and partial fixes still open (wins and losses live in GitHub; nothing is authored here)
 *   node test_harness/tools/work_queue.js check                online Issue-integrity check (needs network; NOT part of the application suite)
 *
 * The pure functions (groupQueue, mergedSince, directCommits, lintIssue) are exported and held offline by verify_workflow_contract.js, with planted bad cases.
 */
'use strict';
const { execFileSync } = require('child_process');

const KINDS = ['customer-defect', 'architecture', 'qa-verification', 'external-decision', 'process'];
const PLACEHOLDER = /^(none|n\/a|na|tbd|todo|unknown|\?+|-+|\.+)\.?$/i;

function groupQueue(issues) {
  const open = issues.filter(i => !i.pull_request && i.state === 'open');
  const out = {};
  for (const k of [...KINDS, 'unlabelled']) out[k] = [];
  for (const i of open) {
    const names = (i.labels || []).map(l => (typeof l === 'string' ? l : l.name));
    const kind = KINDS.find(k => names.includes(k)) || 'unlabelled';
    out[kind].push({ number: i.number, title: i.title, labels: names, legacy: names.includes('legacy-ledger') });
  }
  for (const k of Object.keys(out)) out[k].sort((a, b) => a.number - b.number);
  return out;
}

function mergedSince(pulls, since) {
  const t = Date.parse(since);
  if (Number.isNaN(t)) throw new Error('bad --since date: ' + since);
  return pulls.filter(p => p.merged_at && Date.parse(p.merged_at) >= t)
    .sort((a, b) => Date.parse(a.merged_at) - Date.parse(b.merged_at))
    .map(p => ({ merged_at: p.merged_at, number: p.number, title: p.title, sha: (p.merge_commit_sha || '').slice(0, 7) }));
}

// Problems with one Issue's text. Pure; the online `check` applies it to live Issues, the offline test applies it to planted ones.
function lintIssue(issue) {
  const names = (issue.labels || []).map(l => (typeof l === 'string' ? l : l.name));
  const body = String(issue.body || ''), problems = [];
  const outsideCode = body.replace(/`[^`]*`/g, '').replace(/\]\([^)]*\)/g, '](');
  if (names.includes('external-decision')) {
    const m = /^###[ \t]*Default in force[^\n]*\n?([\s\S]*?)(?=^###[ \t]|(?![\s\S]))/im.exec(body);
    const text = m ? m[1].replace(/\s+/g, ' ').trim() : '';
    if (!m) problems.push('external-decision without a "Default in force" section');
    else if (text.length < 12 || PLACEHOLDER.test(text)) problems.push('"Default in force" is empty or a placeholder');
  }
  if (names.includes('legacy-ledger')) {
    if (!/LEGACY-LEDGER-\d+/.test(body)) problems.push('legacy-ledger Issue without a LEGACY-LEDGER-n provenance reference');
    const bare = [...outsideCode.matchAll(/(?<![\w/&-])#(\d+)\b/g)].map(m => m[1]).filter(n => n !== String(issue.trackerNumber || ''));
    if (bare.length) problems.push('bare #n reference(s) in a migrated Issue (would link to an unrelated GitHub number): ' + [...new Set(bare)].join(', '));
  }
  return problems;
}

// ---- network layer (CLI only) ---------------------------------------------------------------------------------------------------------------------------------
function repo() {
  if (process.env.GITHUB_REPOSITORY) return process.env.GITHUB_REPOSITORY;
  try { const u = execFileSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' }).trim(); const m = /github\.com[/:]([^/]+\/[^/.]+)/.exec(u); if (m) return m[1]; } catch (e) { /* fall through */ }
  return 'tommichael88/booktomnyc';
}
function gh(path) {
  const all = [];
  for (let page = 1; page <= 20; page++) {
    const sep = path.includes('?') ? '&' : '?';
    const chunk = JSON.parse(execFileSync('gh', ['api', `${path}${sep}per_page=100&page=${page}`], { encoding: 'utf8', maxBuffer: 64 << 20 }));
    all.push(...chunk);
    if (chunk.length < 100) break;
  }
  return all;
}

// Commits that reached main without a pull request (a direct push is part of the chronology too). `commits` are REST commit objects each given a `prs` array
// (the pull requests GitHub associates with it); a merge commit of a pull request, or any commit that belongs to one, is not direct.
function directCommits(commits, since) {
  const t = Date.parse(since);
  if (Number.isNaN(t)) throw new Error('bad --since date: ' + since);
  return commits.filter(c => Date.parse(c.commit.committer.date) >= t && (c.prs || []).length === 0)
    .sort((a, b) => Date.parse(a.commit.committer.date) - Date.parse(b.commit.committer.date))
    .map(c => ({ date: c.commit.committer.date, sha: c.sha.slice(0, 7), title: c.commit.message.split('\n')[0] }));
}

// ---- wins AND lessons ----------------------------------------------------------------------------------------------------------------------------------------
// A merged-PR changelog is not an engineering history: what was tried and rejected, what a counterexample reversed, and what a partial fix left open must be
// discoverable too (TIMELINE.md's value). Everything here is DERIVED from GitHub objects the work already produces; the only capture is one short note, written
// once when a lesson is material: an "Outcome / learning" paragraph in the PR, or an Issue labelled `lesson` (or `reversal`) for what outlives a PR. Pure; the
// CLI fetches the objects, verify_workflow_contract.js plants (a)-(e) against it.
const LESSON_LABELS = ['lesson', 'reversal'];
const names = x => (x.labels || []).map(l => (typeof l === 'string' ? l : l.name));
const isBot = p => !!p.user && (p.user.type === 'Bot' || /\[bot\]$/.test(p.user.login || ''));
// History must keep material losses whoever wrote the PR. A closed-unmerged PR is hidden from the lessons view ONLY when every one of these holds: a bot wrote it, something says
// affirmatively that it was superseded or replaced, and there is no sign of a lesson (no Outcome / learning, no lesson/reversal/security label) and no negative evidence in its title,
// its comments or the part of its body the project (not the bot's release-notes boilerplate) wrote. Anything else stays listed, if need be as `unexplained`: a noisy item is better
// than a lost lesson. `--all` lists the hidden ones too, and the default view says how many it hid.
const SUPERSEDED = /\b(superseded|supersedes|replaced by|obsoleted by)\b/i;
const NEGATIVE = /\b(fail\w*|broke\w*|break\w*|regress\w*|vulnerab\w*|security|incident|revert\w*|reject\w*|wrong|mismatch\w*|conflict\w*|outage|rollback|cve-\d+|exploit\w*|abandon\w*|did not work|doesn't work|can't|cannot|unsafe)\b/i;
const botOwnText = body => String(body || '').replace(/<details>[\s\S]*?<\/details>/gi, ' ').replace(/https?:\/\/[^\s)>"']+/g, ' ').split(/Dependabot will resolve any conflicts|Dependabot commands and options|You can trigger Dependabot actions/i)[0];
function isHousekeeping(p) {
  if (!isBot(p)) return false;
  if (names(p).some(l => LESSON_LABELS.includes(l) || /security/i.test(l))) return false;
  if (outcomeNote(p.body)) return false;
  const said = [p.closing_note, p.all_comments, p.body].map(x => String(x || '')).join('\n');
  if (!SUPERSEDED.test(said)) return false;
  return !NEGATIVE.test([p.title, p.closing_note, p.all_comments, botOwnText(p.body)].map(x => String(x || '')).join('\n'));
}
const squash = (s, n = 280) => { const t = String(s || '').replace(/<!--[\s\S]*?-->/g, ' ').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
// The text under an "Outcome / learning" (or "Outcome"/"Learning") heading or bold lead-in, up to the next heading; '' when there is none or it is a placeholder.
function outcomeNote(body) {
  const m = /(?:^|\n)\s*(?:#{1,6}\s*|\*\*)\s*(?:outcome\s*(?:\/|and|&)?\s*learning|outcome|learning|lesson)[^\n]*\n([\s\S]*?)(?=\n\s*(?:#{1,6}\s|\*\*[^*\n]+\*\*)|$)/i.exec(String(body || ''));
  const t = m ? squash(m[1]) : '';
  return t.length < 12 || PLACEHOLDER.test(t) ? '' : t;
}
// `refs #n` in a PR body (not `fixes/closes/resolves #n`): the PR said it left that Issue's work unfinished.
function partialRefs(body) {
  const out = new Set(), t = String(body || '');
  for (const m of t.matchAll(/(?:^|[^\w])refs?:?\s+#(\d+)/gi)) out.add(Number(m[1]));
  for (const m of t.matchAll(/(?:fixes|closes|resolves)\s+#(\d+)/gi)) out.delete(Number(m[1]));
  return [...out].sort((a, b) => a - b);
}
// pulls: REST pull objects (closed ones; `closing_note` may carry the closing comment); issues: REST issue objects of ANY state (pull requests among them are skipped).
// Returns entries { date, kind: win|loss|lesson|decision, number, title, note, partial, unexplained }, oldest first. A closed-unmerged PR is ALWAYS listed (a loss
// that is not written down shows as `unexplained`, it is never dropped); a merged PR is a win and lists the Issues it only `Refs`; an Issue labelled lesson/reversal
// is a lesson in any state; a closed external-decision Issue is a recorded decision. An unlabelled flaky-CI Issue is none of these: only a diagnosed one is a lesson.
function learningHistory(pulls, issues, since, opts = {}) {
  const t = Date.parse(since);
  if (Number.isNaN(t)) throw new Error('bad --since date: ' + since);
  const open = new Set((issues || []).filter(i => !i.pull_request && i.state === 'open').map(i => i.number));
  const out = [];
  for (const p of pulls || []) {
    const merged = !!p.merged_at, when = merged ? p.merged_at : p.closed_at;
    if (!when || Date.parse(when) < t) continue;
    if (merged) out.push({ date: when, kind: 'win', number: p.number, title: p.title, note: outcomeNote(p.body), partial: partialRefs(p.body).filter(n => open.has(n)), unexplained: false });
    else if (p.state === 'closed' && (opts.all || !isHousekeeping(p))) {
      const note = outcomeNote(p.body) || squash(p.closing_note || '', 280);
      out.push({ date: when, kind: 'loss', number: p.number, title: p.title, note, partial: [], unexplained: note.length < 12, ...(isHousekeeping(p) ? { housekeeping: true } : {}) });
    }
  }
  for (const i of issues || []) {
    if (i.pull_request) continue;
    const ls = names(i), lesson = ls.some(l => LESSON_LABELS.includes(l)), decision = i.state === 'closed' && ls.includes('external-decision');
    if (!lesson && !decision) continue;
    const when = (i.state === 'closed' && i.closed_at) || i.created_at;
    if (!when || Date.parse(when) < t) continue;
    out.push({ date: when, kind: lesson ? 'lesson' : 'decision', number: i.number, title: i.title, note: squash(i.body, 420), partial: [], unexplained: false, reversal: ls.includes('reversal') });
  }
  return out.sort((a, b) => Date.parse(a.date) - Date.parse(b.date) || a.number - b.number);
}
// Problems with a lesson Issue (any state): it must say what was learned and point at the evidence a later reader follows (a PR/Issue/CI link or #n).
function lessonProblems(issue) {
  const ls = names(issue);
  if (!ls.some(l => LESSON_LABELS.includes(l)) || issue.pull_request) return [];
  const body = String(issue.body || ''), text = squash(body.replace(/https?:\/\/\S+|#\d+/g, ' '), 4000), p = [];
  if (text.length < 80) p.push('a lesson states what was learned (a few lines: what was observed, what was tried and why it failed or was reversed, what is true now)');
  if (!/(https?:\/\/\S+|(?:^|[^\w&])#\d+)/.test(body)) p.push('a lesson links its evidence (the PR, Issue or CI run it came from), so a later reader can follow it back');
  return p;
}

// Reference integrity (online). `refs`: [{ number, source, active, expect: 'issue'|'pull_request', needs: [legacy ids the Issue body must name] }]; `lookup(n)` returns the
// GitHub object (issue or pull request) or null. A historical citation (active: false) may point at a closed Issue; an obligation that is still active may not, and a PR is
// accepted only where the mapping says so (expect: 'pull_request'), so a mapping cannot quietly point at the wrong kind of thing.
function refProblems(refs, lookup) {
  const out = [];
  for (const r of refs) {
    const where = `${r.source}: #${r.number}`;
    if (!Number.isInteger(r.number) || r.number <= 0) { out.push(`${where} is not a positive Issue number`); continue; }
    const o = lookup(r.number);
    if (!o) { out.push(`${where} does not exist`); continue; }
    const isPr = !!o.pull_request, expect = r.expect || 'issue';
    if (expect === 'issue' && isPr) out.push(`${where} is a pull request, not an Issue (open an Issue, or type the mapping tracked_as: pull_request)`);
    else if (expect === 'pull_request' && !isPr) out.push(`${where} is typed as a pull request but is an Issue`);
    if (r.active && o.state !== 'open') out.push(`${where} is ${o.state} but an active obligation still points at it (update the mapping, or reopen)`);
    if (!isPr) for (const id of r.needs || []) if (!new RegExp('LEGACY-LEDGER-' + id + '(?!\\d)').test(String(o.body || ''))) out.push(`${where} does not name LEGACY-LEDGER-${id}, which the accounting maps to it`);
  }
  return out;
}

// The references a repository holds: the accounting's open mappings (active; the Issue must name every ledger entry mapped to it) and every `issue:n` a ratchet cites.
function collectRefs(root) {
  const fs = require('fs'), path = require('path'), refs = [];
  const acc = JSON.parse(fs.readFileSync(path.join(root, 'test_harness/fixtures/legacy_ledger_accounting.json'), 'utf8'));
  const open = new Set(['ACTIONABLE', 'EXTERNAL', 'ASSOCIATED']);
  const byIssue = new Map();
  for (const r of acc.rows) if (open.has(r.disposition)) { if (!byIssue.has(r.issue)) byIssue.set(r.issue, { ids: [], types: new Set() }); const e = byIssue.get(r.issue); e.ids.push(r.id); e.types.add(r.tracked_as || 'issue'); }
  for (const [n, e] of byIssue) refs.push({ number: n, source: `legacy_ledger_accounting.json (LEGACY-LEDGER-${e.ids.join(', ')})`, active: true, expect: e.types.has('pull_request') ? 'pull_request' : 'issue', needs: e.types.has('pull_request') ? [] : e.ids });
  const skip = new Set(['verify_workflow_contract.js', '_ledger_ref.js']);
  const dirs = ['test_harness', 'test_harness/fixtures'];
  for (const d of dirs) for (const f of fs.readdirSync(path.join(root, d))) {
    if (skip.has(f) || !/\.(js|json)$/.test(f) || f === 'legacy_ledger_accounting.json') continue;
    const text = fs.readFileSync(path.join(root, d, f), 'utf8');
    for (const m of text.matchAll(/\bissue:(\d+)\b/g)) refs.push({ number: Number(m[1]), source: `${d}/${f}`, active: true, expect: 'issue', needs: [] });
  }
  return refs;
}

function main(argv) {
  const [cmd] = argv[0] && !argv[0].startsWith('--') ? [argv[0]] : [''];
  const opt = n => { const i = argv.indexOf('--' + n); return i < 0 ? null : argv[i + 1]; };
  const R = repo();
  if (cmd === 'history') {
    const since = opt('since'); if (!since) { console.error('history needs --since YYYY-MM-DD'); return 2; }
    const lessons = argv.includes('--lessons');
    const closed = gh(`repos/${R}/pulls?state=closed&sort=updated&direction=desc&per_page=100`);
    const rows = mergedSince(closed, since);
    let direct = [];
    if (!lessons) {   // the per-commit PR lookup is one request each: only the full chronology needs it
      const recent = gh(`repos/${R}/commits?sha=main&since=${encodeURIComponent(new Date(since).toISOString())}&per_page=100`);
      for (const c of recent) c.prs = gh(`repos/${R}/commits/${c.sha}/pulls`);
      direct = directCommits(recent, since);
    }
    // wins AND lessons: closed-unmerged PRs (with their closing comment), lesson/reversal Issues, closed decisions, and the Issues a merged PR only `Refs`
    const iss = gh(`repos/${R}/issues?state=all&since=${encodeURIComponent(new Date(since).toISOString())}&per_page=100`);
    for (const p of closed) if (!p.merged_at && p.closed_at && Date.parse(p.closed_at) >= Date.parse(since)) {
      const cs = gh(`repos/${R}/issues/${p.number}/comments?per_page=100`); p.closing_note = cs.length ? cs[cs.length - 1].body : ''; p.all_comments = cs.map(c => c.body).join('\n').slice(0, 6000);
    }
    const open = gh(`repos/${R}/issues?state=open&per_page=100`);
    const all = [...iss, ...open.filter(o => !iss.some(i => i.number === o.number))];
    const full = learningHistory(closed, all, since, { all: true }).filter(e => !lessons || e.kind !== 'win' || e.partial.length);
    const hidden = full.filter(e => e.housekeeping), entries = argv.includes('--all') ? full : full.filter(e => !e.housekeeping);
    const url = e => `https://github.com/${R}/${e.kind === 'win' || e.kind === 'loss' ? 'pull' : 'issues'}/${e.number}`;
    if (argv.includes('--json')) console.log(JSON.stringify(lessons ? { learnings: entries.map(e => ({ ...e, url: url(e) })) } : { merged_pull_requests: rows, direct_commits_to_main: direct, learnings: entries.map(e => ({ ...e, url: url(e) })) }, null, 1));
    else {
      if (!lessons) {
        rows.forEach(r => console.log(`${r.merged_at.slice(0, 16)}  #${r.number}  ${r.sha}  ${r.title}`));
        if (direct.length) console.log('\nDirect commits to main (no pull request):');
        direct.forEach(d => console.log(`${d.date.slice(0, 16)}  ${d.sha}  ${d.title}`));
        console.log('\nWins, losses and lessons (closed-unmerged PRs, lesson/reversal Issues, decisions, partial fixes; dates are UTC):');
      }
      entries.filter(e => !lessons ? e.kind !== 'win' || e.partial.length || e.note : true).forEach(e => {
        console.log(`${e.date.slice(0, 10)}  ${e.kind.toUpperCase()}${e.reversal ? ' (reversal)' : ''}  #${e.number}  ${e.title}\n    ${url(e)}`);
        if (e.note) console.log(`    ${e.note}`);
        if (e.unexplained) console.log('    (no rationale recorded: add one to the PR or its Issue)');
        if (e.partial.length) console.log(`    partial: still open ${e.partial.map(n => '#' + n).join(', ')}`);
      });
      if (hidden.length && !argv.includes('--all')) console.log(`\n(${hidden.length} superseded bot PR(s) with no lesson or negative evidence not shown: ${hidden.map(e => '#' + e.number).join(', ')}; add --all to list them)`);
    }
    return 0;
  }
  if (cmd === 'refs') {
    const refs = collectRefs(require('path').resolve(__dirname, '../..'));
    const cache = new Map();
    const lookup = n => { if (!cache.has(n)) { try { cache.set(n, JSON.parse(execFileSync('gh', ['api', `repos/${R}/issues/${n}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 16 << 20 }))); } catch (e) { cache.set(n, null); } } return cache.get(n); };
    const probs = refProblems(refs, lookup);
    probs.forEach(p => console.log(p));
    console.log(probs.length ? `${probs.length} reference problem(s) in ${refs.length} references` : `ok: ${refs.length} references resolve to the right kind of open item and the Issues name the ledger entries mapped to them`);
    return probs.length ? 1 : 0;
  }
  const issues = gh(`repos/${R}/issues?state=open`);
  if (cmd === 'check') {
    let bad = 0;
    for (const i of issues.filter(x => !x.pull_request)) for (const p of lintIssue({ ...i, trackerNumber: 31 })) { bad++; console.log(`#${i.number}: ${p}`); }
    for (const i of gh(`repos/${R}/issues?state=all&labels=lesson&per_page=100`).concat(gh(`repos/${R}/issues?state=all&labels=reversal&per_page=100`))) for (const p of lessonProblems(i)) { bad++; console.log(`#${i.number}: ${p}`); }
    console.log(bad ? `${bad} problem(s)` : `ok: ${issues.filter(x => !x.pull_request).length} open Issues pass the integrity check`);
    return bad ? 1 : 0;
  }
  const g = groupQueue(issues), kind = opt('kind');
  if (argv.includes('--json')) { console.log(JSON.stringify(kind ? g[kind] : g, null, 1)); return 0; }
  for (const k of Object.keys(g)) {
    if (kind && k !== kind) continue;
    if (!g[k].length) continue;
    console.log(`\n== ${k} (${g[k].length})`);
    g[k].forEach(i => console.log(`#${i.number}  ${i.title}${i.legacy ? '  [legacy]' : ''}`));
  }
  return 0;
}

module.exports = { groupQueue, mergedSince, directCommits, learningHistory, isHousekeeping, outcomeNote, partialRefs, lessonProblems, lintIssue, refProblems, collectRefs, KINDS };
if (require.main === module) process.exit(main(process.argv.slice(2)));
