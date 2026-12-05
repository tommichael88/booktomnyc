#!/usr/bin/env node
/**
 * verify_workflow_contract.js -- the deterministic, offline contract of the Issues-based engineering workflow.
 *
 * @enforces R-DOC-SINGLEPURPOSE
 * @enforces R-DOC-NOSTALE
 * @enforces R-TEST-CANFAIL
 *
 * WHAT IT HOLDS (stdlib only; no network, no GitHub; runs in CI, a fresh clone, or a bare sandbox)
 *   1. MIGRATION COMPLETENESS. The legacy ledger (PENDING_DECISIONS.md, frozen history) is accounted for by test_harness/fixtures/legacy_ledger_accounting.json:
 *      every unique numbered heading has exactly one row with a known disposition; open dispositions carry an Issue number; closed ones do not.
 *   2. FROZEN HISTORY. The ledger's bytes equal the hash recorded at cutover, so nothing is routinely appended to it again.
 *   3. ISSUE INTEGRITY RULES (the same pure function the online `work_queue.js check` applies to live Issues): a decision without a real default, a migrated
 *      Issue without provenance, a bare "#n" that would link to an unrelated GitHub number.
 *   4. THE FORMS: the decision form requires its default; the PR template carries the Fixes/Refs rule.
 *   5. THE VIEWS: the queue groups open Issues by kind without PRs or closed ones; the history lists merged PRs from a date, in order.
 *
 * NON-VACUITY (R-TEST-CANFAIL). Every rule is also run on a planted bad case that must be reported: an unmapped ID, a doubly-assigned ID, an open ID with no
 * Issue, a closed ID that still points at one, an unknown disposition, an edited ledger, a decision with an empty / placeholder / absent default, a legacy
 * Issue with a bare number, a form without the required default.
 *
 * NOT COVERED (named): that a given Issue exists or is open (online check), and that a disposition is *right* (independent QA sampling; the fixture records
 * the evidence strength of each). Exit 0 = contract holds.
 */
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { groupQueue, mergedSince, directCommits, lintIssue, refProblems, collectRefs, learningHistory, outcomeNote, partialRefs, lessonProblems } = require('./tools/work_queue.js');
const ROOT = process.env.BTNYC_ROOT ? path.resolve(process.env.BTNYC_ROOT) : path.resolve(__dirname, '..');
let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) { passed++; console.log('  ✓ ' + label); } else { failed++; console.log('  ✗ ' + label + (detail ? ' -- ' + detail : '')); } };
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const OPEN = new Set(['ACTIONABLE', 'EXTERNAL', 'ASSOCIATED']);
const CLOSED = new Set(['RESOLVED', 'SUPERSEDED_OR_HISTORICAL', 'DURABLE_SPEC']);

// ---- pure checks ---------------------------------------------------------------------------------------------------------------------------------------------
const ledgerIds = text => [...new Set([...text.matchAll(/^###\s+#(\d+)\b/gm)].map(m => Number(m[1])))].sort((a, b) => a - b);
function accountingProblems(ids, rows) {
  const p = [], seen = new Map();
  for (const r of rows) seen.set(r.id, (seen.get(r.id) || 0) + 1);
  for (const id of ids) if (!seen.has(id)) p.push(`unmapped: LEGACY-LEDGER-${id} has no disposition`);
  for (const [id, n] of seen) { if (n > 1) p.push(`doubly assigned: LEGACY-LEDGER-${id} has ${n} rows`); if (!ids.includes(id)) p.push(`phantom: LEGACY-LEDGER-${id} is not a ledger heading`); }
  for (const r of rows) {
    if (!OPEN.has(r.disposition) && !CLOSED.has(r.disposition)) p.push(`unknown disposition "${r.disposition}" for LEGACY-LEDGER-${r.id}`);
    else if (OPEN.has(r.disposition) && !(Number.isInteger(r.issue) && r.issue > 0)) p.push(`falsely inactive: open LEGACY-LEDGER-${r.id} (${r.disposition}) has no positive Issue number (${r.issue})`);
    else if (CLOSED.has(r.disposition) && r.issue != null) p.push(`falsely active: closed LEGACY-LEDGER-${r.id} (${r.disposition}) points at Issue ${r.issue}`);
    if (r.tracked_as !== undefined && (r.tracked_as !== 'pull_request' || !OPEN.has(r.disposition))) p.push(`bad exception: LEGACY-LEDGER-${r.id} tracked_as "${r.tracked_as}" (only an open row may be tracked as a pull_request)`);
  }
  return p;
}
const sha = buf => crypto.createHash('sha256').update(buf).digest('hex');

// ---- 1. migration completeness --------------------------------------------------------------------------------------------------------------------------------
console.log('verify_workflow_contract.js');
console.log('\n1. Every legacy ledger ID has exactly one disposition');
const fixture = JSON.parse(read('test_harness/fixtures/legacy_ledger_accounting.json'));
const ledgerBuf = fs.readFileSync(path.join(ROOT, 'PENDING_DECISIONS.md'));
const ids = ledgerIds(ledgerBuf.toString('utf8'));
check(`the ledger parses to ${ids.length} unique numbered entries (floor 200: the file is being read)`, ids.length >= 200);
const real = accountingProblems(ids, fixture.rows);
check(`all ${fixture.rows.length} rows account for all ${ids.length} IDs, none unmapped, doubled, phantom, falsely active or falsely inactive`, real.length === 0, real.slice(0, 5).join(' | '));
{
  const dropped = fixture.rows.filter(r => r.id !== ids[10]);
  check('planted: a dropped row is reported as unmapped', accountingProblems(ids, dropped).some(s => s.startsWith('unmapped')));
  check('planted: a duplicated row is reported as doubly assigned', accountingProblems(ids, [...fixture.rows, fixture.rows[3]]).some(s => s.startsWith('doubly')));
  const openRow = fixture.rows.findIndex(r => OPEN.has(r.disposition)), closedRow = fixture.rows.findIndex(r => CLOSED.has(r.disposition));
  const noIssue = fixture.rows.map((r, i) => i === openRow ? { ...r, issue: null } : r);
  check('planted: an open entry with no Issue is reported as falsely inactive', accountingProblems(ids, noIssue).some(s => s.startsWith('falsely inactive')));
  const reopened = fixture.rows.map((r, i) => i === closedRow ? { ...r, issue: 99 } : r);
  check('planted: a closed entry that points at an Issue is reported as falsely active', accountingProblems(ids, reopened).some(s => s.startsWith('falsely active')));
  const odd = fixture.rows.map((r, i) => i === 0 ? { ...r, disposition: 'MAYBE' } : r);
  check('planted: an unknown disposition is reported', accountingProblems(ids, odd).some(s => s.startsWith('unknown')));
  check('planted: a phantom ID is reported', accountingProblems(ids, [...fixture.rows, { id: 99999, disposition: 'RESOLVED', issue: null }]).some(s => s.startsWith('phantom')));
  check('planted: Issue number 0 or a negative one is not an Issue', accountingProblems(ids, fixture.rows.map((r, i) => i === 0 && OPEN.has(r.disposition) ? { ...r, issue: 0 } : (OPEN.has(r.disposition) && r.id === fixture.rows.find(x => OPEN.has(x.disposition)).id ? { ...r, issue: -3 } : r))).some(s => s.startsWith('falsely inactive')));
  check('planted: a closed row cannot carry the pull_request exception, and an unknown exception is reported', accountingProblems(ids, fixture.rows.map(r => r.disposition === 'RESOLVED' && r.id === fixture.rows.find(x => x.disposition === 'RESOLVED').id ? { ...r, tracked_as: 'pull_request' } : r)).some(s => s.startsWith('bad exception')) && accountingProblems(ids, fixture.rows.map(r => r.id === 125 ? { ...r, tracked_as: 'wiki' } : r)).some(s => s.startsWith('bad exception')));
  check('LEGACY-LEDGER-125 is RESOLVED now that its pull request (PR 29) merged: no row points at a closed PR, and no row still carries the exception', (r => r && r.disposition === 'RESOLVED' && r.issue == null)(fixture.rows.find(x => x.id === 125)) && !fixture.rows.some(r => r.tracked_as) && accountingProblems(ids, fixture.rows).length === 0);
  check('the pull_request exception is still supported: an OPEN row may be tracked in a PR, and is then not read as a missing Issue', accountingProblems(ids, fixture.rows.map(r => r.id === 126 ? { ...r, tracked_as: 'pull_request' } : r)).length === 0);
}

// ---- 2b. online reference integrity (the pure rule; the network scan is `work_queue.js refs`, deliberately not in the application suite) ------------------------------
console.log('\n2b. Reference integrity rule (planted)');
{
  const world = { 10: { number: 10, state: 'open', body: 'LEGACY-LEDGER-7 and LEGACY-LEDGER-8' }, 11: { number: 11, state: 'closed', body: 'LEGACY-LEDGER-9' }, 12: { number: 12, state: 'open', pull_request: {}, body: '' }, 13: { number: 13, state: 'open', body: 'LEGACY-LEDGER-70' } };
  const look = n => world[n] || null;
  const R = (n, o = {}) => ({ number: n, source: 'x', active: true, expect: 'issue', needs: [], ...o });
  check('an open Issue naming every mapped ledger entry is accepted', refProblems([R(10, { needs: [7, 8] })], look).length === 0);
  check('planted: a number that does not exist is reported', refProblems([R(999999)], look).some(s => /does not exist/.test(s)));
  check('planted: issue 0 and a negative number are reported', refProblems([R(0), R(-1)], look).length === 2);
  check('planted: a pull request where an Issue is expected is reported', refProblems([R(12)], look).some(s => /is a pull request, not an Issue/.test(s)));
  check('... but accepted when the mapping is typed as a pull request, and an Issue typed as a PR is reported', refProblems([R(12, { expect: 'pull_request' })], look).length === 0 && refProblems([R(10, { expect: 'pull_request' })], look).some(s => /typed as a pull request but is an Issue/.test(s)));
  check('planted: a closed Issue behind an active obligation is reported, a closed one behind a historical citation is not', refProblems([R(11)], look).some(s => /closed but an active obligation/.test(s)) && refProblems([R(11, { active: false })], look).length === 0);
  check('planted: an Issue that does not name a ledger entry the accounting maps to it is reported (7 is named, 9 is not)', refProblems([R(10, { needs: [7, 9] })], look).some(s => /does not name LEGACY-LEDGER-9/.test(s)) && refProblems([R(13, { needs: [7] })], look).some(s => /does not name LEGACY-LEDGER-7/.test(s)));
  check('the references this repository holds are collected: every open accounting row (one per mapped Issue) is active and typed', (() => { const refs = collectRefs(ROOT); const open = fixture.rows.filter(r => OPEN.has(r.disposition)); return refs.filter(r => /legacy_ledger_accounting/.test(r.source)).length === new Set(open.map(r => r.issue)).size && refs.every(r => r.active); })());}

// ---- 2c. the online workflow is read-only and separate from the application suite ---------------------------------------------------------------------------
console.log('\n2c. The online integrity workflow is least-privilege and not part of the application suite');
{
  const wf = read('.github/workflows/workflow-integrity.yml'), suite = read('.github/workflows/application-suite.yml');
  const perms = block => { const m = /^permissions:\n((?:[ \t]+\S.*\n)+)/m.exec(block); return m ? m[1] : null; };
  const writes = block => (perms(block) || '').split('\n').filter(l => /:\s*write\b/.test(l));
  check('the online workflow declares permissions and none of them is write', perms(wf) !== null && writes(wf).length === 0);
  check('planted: a workflow granting a write permission, or none at all, is reported', writes('permissions:\n  contents: read\n  issues: write\n').length === 1 && perms('on: push\n') === null);
  check('it runs the two online checks (check, refs) and the application suite does not call the network tool', /work_queue\.js check/.test(wf) && /work_queue\.js refs/.test(wf) && !/work_queue\.js/.test(suite));
  check('the suite gives the freshness check the change under test (push "before" SHA or pull-request base)', /BTNYC_BASE:\s*\$\{\{\s*github\.event\.pull_request\.base\.sha\s*\|\|\s*github\.event\.before\s*\}\}/.test(suite));
}

// ---- 2. frozen history ----------------------------------------------------------------------------------------------------------------------------------------
console.log('\n2. The legacy ledger is frozen history');
const BANNER = /^> \*\*FROZEN HISTORICAL \/ LEGACY[^\n]*\n\n/;
const bodyOf = buf => Buffer.from(buf.toString('utf8').replace(BANNER, ''), 'utf8');
for (const [file, want] of Object.entries(fixture.frozen_body_sha256)) {
    check(`${file}: apart from its FROZEN banner it is byte-identical to the pre-cutover file (history preserved; an amendment is a deliberate fixture change)`, sha(bodyOf(fs.readFileSync(path.join(ROOT, file)))) === want);
}
const ledgerBodyBuf = bodyOf(ledgerBuf);
check('planted: one appended line changes the hash', sha(Buffer.concat([ledgerBodyBuf, Buffer.from('\n### #999 — a new entry\n')])) !== fixture.frozen_body_sha256['PENDING_DECISIONS.md']);
check('planted: an edited word in the body changes the hash', sha(Buffer.from(ledgerBodyBuf.toString('utf8').replace('Pending Decisions', 'Pending Choices'), 'utf8')) !== fixture.frozen_body_sha256['PENDING_DECISIONS.md']);
check('the banner is removed alone: a file without one hashes the same as with one', sha(bodyOf(Buffer.concat([Buffer.from('> **FROZEN HISTORICAL / LEGACY — x.**\n\n'), ledgerBodyBuf]))) === sha(ledgerBodyBuf));

// ---- 3. Issue integrity rules ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n3. Issue integrity rules');
const dec = (def) => ({ number: 7, labels: ['external-decision'], body: `### What is needed\nX\n\n### Default in force\n${def}\n\n### Done when\nY` });
check('a decision with a real default passes', lintIssue(dec('Unchanged: one flat price stays, on the record as known-wrong.')).length === 0);
check('planted: a decision with no default section is reported', lintIssue({ number: 7, labels: ['external-decision'], body: '### Done when\nY' }).length === 1);
check('planted: an empty default is reported', lintIssue(dec('')).length === 1);
check('planted: a placeholder default ("TBD", "n/a", "none") is reported', ['TBD', 'n/a', 'none.'].every(d => lintIssue(dec(d)).length === 1));
const mig = body => ({ number: 40, labels: ['legacy-ledger'], body, trackerNumber: 31 });
check('a migrated Issue with provenance and only code-spanned/tracker numbers passes', lintIssue(mig('**Legacy:** LEGACY-LEDGER-83 · [src](https://x/y#L1-L2) · tracker #31\nSee `#83` in the ledger.')).length === 0);
check('planted: a migrated Issue with no LEGACY-LEDGER reference is reported', lintIssue(mig('just text')).length === 1);
check('planted: a bare ledger number in a migrated Issue is reported (it would link to an unrelated GitHub number)', lintIssue(mig('LEGACY-LEDGER-83 and also #66 here')).some(s => /bare/.test(s)));
check('a legitimate link to another Issue is accepted: a descriptive hyperlink and the issue:n form (the pilot #34 -> #94 case)', lintIssue(mig('LEGACY-LEDGER-185; the separate mapping review is [Issue 94](https://github.com/o/r/issues/94) (issue:94)')).length === 0);
check('planted: the same cross-reference written as a bare number is the thing reported (collision rule kept)', lintIssue(mig('LEGACY-LEDGER-185; the mapping review is #94')).some(s => /bare #n.*94/.test(s)));

// ---- 4. the forms ---------------------------------------------------------------------------------------------------------------------------------------------
console.log('\n4. The forms carry the contract');
const decisionForm = read('.github/ISSUE_TEMPLATE/decision-needed.yml');
const blockOf = (t, id) => t.split(/^  - type:/m).find(b => new RegExp('\\bid:\\s*' + id + '\\b').test(b)) || '';
const requiresDefault = t => /required:\s*true/.test(blockOf(t, 'default')) && /labels:\s*\[external-decision\]/.test(t);
check('the decision form requires a "Default in force" field and applies the external-decision label', requiresDefault(decisionForm));
check('planted: a form whose default is optional is reported', !requiresDefault(decisionForm.replace(blockOf(decisionForm, 'default'), blockOf(decisionForm, 'default').replace('required: true', 'required: false'))));
const pr = read('.github/pull_request_template.md');
check('the PR template states the Fixes/Refs rule', /Fixes #n/.test(pr) && /Refs #n/.test(pr));
check('the PR template invites a short outcome/learning note, including for a PR closed unmerged', /Outcome \/ learning/.test(pr) && /unmerged/.test(pr));
check('a lesson form exists, carries the lesson label and asks for the learning and its evidence', (f => /labels:\s*\[lesson\]/.test(f) && /id:\s*learned/.test(f) && /id:\s*evidence/.test(f))(read('.github/ISSUE_TEMPLATE/lesson.yml')));
check('CLAUDE.md points a new session at the lessons view', /--lessons/.test(read('CLAUDE.md')) && /Outcome \/ learning/.test(read('CLAUDE.md')));
check('the work-item form asks for observed state, outcome and done-when', ['observed', 'outcome', 'done'].every(k => new RegExp('id:\\s*' + k).test(read('.github/ISSUE_TEMPLATE/work-item.yml'))));

// ---- 5. the views ---------------------------------------------------------------------------------------------------------------------------------------------
console.log('\n5. The on-demand views');
const issues = [
  { number: 5, state: 'open', title: 'b', labels: [{ name: 'architecture' }] }, { number: 3, state: 'open', title: 'a', labels: [{ name: 'architecture' }, { name: 'legacy-ledger' }] },
  { number: 4, state: 'open', title: 'pr', labels: [], pull_request: {} }, { number: 6, state: 'closed', title: 'done', labels: [{ name: 'architecture' }] }, { number: 8, state: 'open', title: 'u', labels: [] }];
const g = groupQueue(issues);
check('the queue lists open Issues by kind in number order, marks legacy ones', g.architecture.map(i => i.number).join() === '3,5' && g.architecture[0].legacy === true);
check('... leaves out pull requests and closed Issues, and shows unlabelled ones', !JSON.stringify(g).includes('"pr"') && !JSON.stringify(g).includes('"done"') && g.unlabelled.length === 1);
const pulls = [{ number: 1, title: 'old', merged_at: '2026-10-01T00:00:00Z', merge_commit_sha: 'aaaaaaaa1' }, { number: 3, title: 'b', merged_at: '2026-11-20T00:00:00Z', merge_commit_sha: 'cccccccc3' }, { number: 2, title: 'a', merged_at: '2026-11-10T00:00:00Z', merge_commit_sha: 'bbbbbbbb2' }, { number: 4, title: 'closed unmerged', merged_at: null }];
const h = mergedSince(pulls, '2026-11-01');
check('the history lists merged PRs from the date, oldest first, never unmerged or earlier ones', h.map(p => p.number).join() === '2,3' && h[0].sha === 'bbbbbbb');
const mk = (sha, date, msg, prs) => ({ sha: sha + '0000000', commit: { committer: { date }, message: msg }, prs });
const cm = [mk('aaaaaaa', '2026-11-05T10:00:00Z', 'direct fix\n\nbody', []), mk('bbbbbbb', '2026-11-06T10:00:00Z', 'inside a PR', [{ number: 9 }]), mk('ccccccc', '2026-10-01T10:00:00Z', 'too old, direct', []), mk('ddddddd', '2026-11-07T10:00:00Z', 'second direct', [])];
check('history also lists commits pushed to main with no pull request, oldest first, with the first line only', JSON.stringify(directCommits(cm, '2026-11-01').map(d => d.title)) === JSON.stringify(['direct fix', 'second direct']));
check('planted: a commit that belongs to a pull request is not reported as direct, and an old one is out of the window', !directCommits(cm, '2026-11-01').some(d => d.title === 'inside a PR' || d.title === 'too old, direct'));
check('planted: a bad date is an error for the direct-commit view too', (() => { try { directCommits(cm, 'soon'); return false; } catch (e) { return true; } })());
check('planted: a bad date is an error, not an empty history', (() => { try { mergedSince(pulls, 'soon'); return false; } catch (e) { return true; } })());

// ---- 5b. wins AND lessons: a merged-PR changelog is not an engineering history ---------------------------------------------------------------------------------
console.log('\n5b. The history keeps losses and lessons, not only merges (planted (a)-(e) + mutations)');
const lab = (...n) => n.map(name => ({ name }));
const LP = [
  { number: 60, state: 'closed', title: 'a. merged win', merged_at: '2026-11-12T00:00:00Z', closed_at: '2026-11-12T00:00:00Z', body: 'What and why: x.\n\n**Outcome / learning**\nBefore: 26 exact quotes below the bar. After: 0 (verify_price_precision PIN 26 -> 0, run 123456).\n\n**Verification**\nrun' },
  { number: 61, state: 'closed', title: 'b. failed experiment, rationale in the PR', merged_at: null, closed_at: '2026-11-13T00:00:00Z', body: 'Try the range display.\n\n**Outcome / learning**\nRejected: a range fails R-PRICE-PRECISION for hourly services because the upper bound is itself an unevidenced exact figure (see #62).' },
  { number: 63, state: 'closed', title: 'b2. closed with the reason only in the closing comment', merged_at: null, closed_at: '2026-11-14T00:00:00Z', body: 'Try y.', closing_note: 'Closing: the golden master moved on every price; reverted approach, see #64.' },
  { number: 65, state: 'closed', title: 'b3. closed with no rationale anywhere', merged_at: null, closed_at: '2026-11-15T00:00:00Z', body: 'Refs #\n\n**What and why**\n\n' },
  { number: 66, state: 'closed', title: 'e. partial fix', merged_at: '2026-11-16T00:00:00Z', closed_at: '2026-11-16T00:00:00Z', body: 'What and why.\n\nRefs #50, Refs #52, Refs #51 (first half), Fixes #51 (second half)' },
  { number: 68, state: 'closed', title: 'bot: dependency bump superseded', merged_at: null, closed_at: '2026-11-15T00:00:00Z', user: { login: 'dependabot[bot]', type: 'Bot' }, body: 'Bumps x from 4 to 7.\n<details><summary>Release notes</summary>Fixes a regression in the parser; breaking: drops node 16.</details>\n[![Dependabot compatibility score](https://dependabot-badges.githubapp.com/badges/compatibility_score?dependency-name=x)](https://docs.github.com/en/github/managing-security-vulnerabilities/about-dependabot-security-updates#about-compatibility-scores)\nDependabot will resolve any conflicts with this PR as long as you do not alter it yourself.', closing_note: 'Superseded by #109' },
  { number: 75, state: 'closed', title: 'bot: dependency bump with a written lesson', merged_at: null, closed_at: '2026-11-21T00:00:00Z', user: { login: 'dependabot[bot]', type: 'Bot' }, body: 'Bumps y from 2 to 3.\n\n**Outcome / learning**\nThe bump moved rounding in the price formatter: the golden master changed on 12 services. Pin y until the formatter owns its rounding.', closing_note: 'Superseded by #110' },
  { number: 76, state: 'closed', title: 'bot: superseded, but the closing comment records a failure', merged_at: null, closed_at: '2026-11-22T00:00:00Z', user: { login: 'dependabot[bot]', type: 'Bot' }, body: 'Bumps z from 1 to 2.', closing_note: 'Superseded by #111; this bump broke the checkout test, see the run' },
  { number: 77, state: 'closed', title: 'bot: closed with no signal of any kind', merged_at: null, closed_at: '2026-11-23T00:00:00Z', user: { login: 'dependabot[bot]', type: 'Bot' }, body: 'Bumps q from 1 to 2.', closing_note: '' },
  { number: 78, state: 'closed', title: 'bot: superseded update, flagged for the owners', merged_at: null, closed_at: '2026-11-24T00:00:00Z', labels: [{ name: 'security' }], user: { login: 'dependabot[bot]', type: 'Bot' }, body: 'Bumps w from 1 to 2.', closing_note: 'Superseded by #112' },
  { number: 79, state: 'closed', title: 'bot: failure documented in an earlier comment, last comment only says superseded', merged_at: null, closed_at: '2026-11-25T00:00:00Z', user: { login: 'dependabot[bot]', type: 'Bot' }, body: 'Bumps v from 1 to 2.', all_comments: 'CI failed: price golden master mismatch after this bump.\nSuperseded by #113', closing_note: 'Superseded by #113' },
  { number: 67, state: 'closed', title: 'old loss', merged_at: null, closed_at: '2026-10-01T00:00:00Z', body: '**Outcome / learning**\nRejected long ago for good reason, kept out of this window.' }];
const LI = [
  { number: 50, state: 'open', title: 'outstanding half', labels: lab('architecture'), created_at: '2026-10-01T00:00:00Z' },
  { number: 51, state: 'open', title: 'finished by the same PR (not yet auto-closed)', labels: [], created_at: '2026-10-01T00:00:00Z' },
  { number: 52, state: 'closed', title: 'already closed', labels: [], created_at: '2026-10-01T00:00:00Z', closed_at: '2026-11-02T00:00:00Z' },
  { number: 70, state: 'closed', title: 'c. decision reversed after a counterexample', labels: lab('reversal'), created_at: '2026-11-17T00:00:00Z', closed_at: '2026-11-17T00:00:00Z', body: 'We ruled the cap was $40 (#34). The counterexample: a 3-room job quotes $38 below its own parts cost (run https://github.com/o/r/actions/runs/9). Reversed: the cap is per-service. Learned: caps are checked against the cheapest bundle, not the average.' },
  { number: 71, state: 'closed', title: 'd. flaky ui test, unexplained', labels: [], created_at: '2026-11-18T00:00:00Z', closed_at: '2026-11-18T00:00:00Z', body: 'failed once, passed on rerun' },
  { number: 72, state: 'closed', title: 'd2. flaky test root-caused: shared timer', labels: lab('lesson'), created_at: '2026-11-19T00:00:00Z', closed_at: '2026-11-19T00:00:00Z', body: 'Observed: verify_x failed 1 in 6 runs. Root cause: two cases share one fake timer so ordering decides (#60). Fixed by giving each case its own clock; limitation: the real page timer is untested.' },
  { number: 73, state: 'closed', title: 'a recorded decision', labels: lab('external-decision'), created_at: '2026-11-03T00:00:00Z', closed_at: '2026-11-20T00:00:00Z', body: 'Ruled: From $X.' },
  { number: 74, state: 'open', title: 'a still-open decision', labels: lab('external-decision'), created_at: '2026-11-03T00:00:00Z', body: 'waiting' }];
const LH = learningHistory(LP, LI, '2026-11-01'), by = n => LH.find(e => e.number === n);
check('(a) a merged success is a win and carries its measured outcome', by(60) && by(60).kind === 'win' && /PIN 26 -> 0/.test(by(60).note));
check('(b) a closed-unmerged failed experiment is a loss with its rejection rationale', by(61) && by(61).kind === 'loss' && /fails R-PRICE-PRECISION/.test(by(61).note) && !by(61).unexplained);
check('(b) ... and the reason may live in the closing comment', by(63) && by(63).kind === 'loss' && /golden master moved/.test(by(63).note) && !by(63).unexplained);
check('(b) ... a loss nobody wrote down is still listed, flagged as unexplained, never dropped', by(65) && by(65).kind === 'loss' && by(65).unexplained === true);
check('(c) a decision reversed by a counterexample is a lesson marked as a reversal, with its text', by(70) && by(70).kind === 'lesson' && by(70).reversal === true && /counterexample/.test(by(70).note));
check('(d) an unexplained flaky-CI Issue is not a lesson; the root-caused one is', !by(71) && by(72) && by(72).kind === 'lesson' && /Root cause/.test(by(72).note));
check('(e) a partial fix lists the Issue it only Refs and left open, not one it fixed or one already closed', JSON.stringify(by(66).partial) === '[50]');
check('a closed decision is recorded; an open one is the work queue\'s, not the history\'s', by(73) && by(73).kind === 'decision' && !by(74));
const hk = (o, all) => learningHistory([{ ...LP.find(p => p.number === 68), ...o }], LI, '2026-11-01', { all })[0];
check('planted: a dependency bot\'s plain superseded bump (boilerplate release notes included) is omitted from the default view, not listed as a loss', !by(68) && !!hk({}, true) && hk({}, true).housekeeping === true);
check('planted: the same closure by a person is preserved as a loss', (b => b && b.kind === 'loss' && !b.housekeeping)(hk({ number: 69, user: { login: 'someone', type: 'User' } })));
check('planted: a bot PR with a substantive failure and a written Outcome / learning is PRESERVED (authorship does not hide a material loss)', by(75) && by(75).kind === 'loss' && /rounding/.test(by(75).note) && !by(75).unexplained);
check('planted: a superseded bot PR whose closing comment records a failure is preserved', by(76) && by(76).kind === 'loss' && /broke the checkout/.test(by(76).note));
check('planted: negative evidence in an EARLIER comment keeps a bot PR even when the last comment only says superseded', !!by(79));
check('planted: a bot PR with no superseded or housekeeping signal at all is kept, flagged unexplained (noisy beats lost)', by(77) && by(77).unexplained === true);
check('planted: a bot PR carrying a security label is preserved even if superseded', !!by(78));
check('the hidden ones are still reachable: { all: true } lists them, flagged housekeeping', (r => r.some(e => e.number === 68 && e.housekeeping) && r.every(e => ![75, 76, 77, 78, 79].includes(e.number) || !e.housekeeping))(learningHistory(LP, LI, '2026-11-01', { all: true })));
check('planted: nothing before the window appears, and the order is oldest first', !by(67) && LH.every((e, i) => i === 0 || Date.parse(LH[i - 1].date) <= Date.parse(e.date)));
check('planted: a bad date is an error, not an empty learning history', (() => { try { learningHistory(LP, LI, 'soon'); return false; } catch (e) { return true; } })());
check('the merged-only view cannot see (b)/(c): that is the gap the learnings view closes', !mergedSince(LP, '2026-11-01').some(p => [61, 63, 65].includes(p.number)));
check('outcomeNote: a placeholder or empty section is no note; partialRefs reads Refs but not Fixes', outcomeNote('**Outcome / learning**\nn/a\n') === '' && outcomeNote('nothing') === '' && JSON.stringify(partialRefs('Refs #5 and Fixes #6 and refs #7')) === '[5,7]');
const lp = (o) => lessonProblems({ labels: lab('lesson'), ...o });
check('a lesson Issue must say what was learned and link its evidence; unlabelled or PR objects are not judged', lp({ body: 'too short #1' }).length === 1 && lp({ body: 'x'.repeat(100) }).length === 1 && lp({ body: 'Observed a thing and its root cause and what is true now, in more than eighty characters of prose. See #12' }).length === 0 && lessonProblems({ labels: [], body: '' }).length === 0);
// MUTATION: delete each behaviour from the source and prove the planted fixtures turn red (so the checks above cannot pass vacuously).
const Module = require('module'), wqPath = path.join(__dirname, 'tools', 'work_queue.js'), wqSrc = fs.readFileSync(wqPath, 'utf8');
const mutant = (from, to) => { if (!wqSrc.includes(from)) return null; const m = new Module(wqPath, null); m.filename = wqPath; m.paths = Module._nodeModulePaths(path.dirname(wqPath)); m._compile(wqSrc.replace(from, to), wqPath); return m.exports; };
const survives = (mut, pred) => { if (!mut) return true; const r = mut.learningHistory(LP, LI, '2026-11-01'); return pred(r); };
check('mutation: dropping closed-unmerged PRs from the view turns (b) red', !survives(mutant("else if (p.state === 'closed' && (opts.all || !isHousekeeping(p))) {", 'else if (false) {'), r => r.some(e => e.number === 61) && r.some(e => e.number === 65)));
check('mutation: treating every bot PR as housekeeping silently drops a bot\'s material loss', !survives(mutant("if (!isBot(p)) return false;\n  if (names(p)", "if (!isBot(p)) return false;\n  return true;\n  if (names(p)"), r => [75, 76, 77, 78, 79].every(n => r.some(e => e.number === n))));
check('mutation: never classifying housekeeping lists dependency noise', !survives(mutant("(opts.all || !isHousekeeping(p))", "(true)"), r => !r.some(e => e.number === 68)));
check('mutation: ignoring a written Outcome / learning hides the bot\'s lesson (75)', !survives(mutant("  if (outcomeNote(p.body)) return false;\n", ""), r => r.some(e => e.number === 75)));
check('mutation: ignoring negative evidence hides a failure (76, 79)', !survives(mutant("return !NEGATIVE.test(", "return !/^never-matches$/.test("), r => r.some(e => e.number === 76) && r.some(e => e.number === 79)));
check('mutation: not requiring an affirmative superseded signal hides an unexplained bot PR (77)', !survives(mutant("  if (!SUPERSEDED.test(said)) return false;\n", ""), r => r.some(e => e.number === 77)));
check('mutation: scanning the bot\'s URLs for negative words (the badge link says "security-vulnerabilities") keeps dependency noise listed', !survives(mutant(".replace(/https?:\\/\\/[^\\s)>\"']+/g, ' ')", ""), r => !r.some(e => e.number === 68)));
check('mutation: ignoring the security label hides a security update (78)', !survives(mutant("|| /security/i.test(l)", ""), r => r.some(e => e.number === 78)));
check('mutation: forgetting the reversal label turns (c) red', !survives(mutant("['lesson', 'reversal']", "['lesson']"), r => r.some(e => e.number === 70)));
check('mutation: listing every Issue instead of only lesson/decision ones turns (d) red', !survives(mutant('if (!lesson && !decision) continue;', ''), r => !r.some(e => e.number === 71)));
check('mutation: treating Fixes like Refs turns (e) red', !survives(mutant("for (const m of t.matchAll(/(?:fixes|closes|resolves)\\s+#(\\d+)/gi)) out.delete(Number(m[1]));", ''), r => JSON.stringify((r.find(e => e.number === 66) || {}).partial) === '[50]'));

// ---- 6. filing references (the ratchets' "ticketed" rule) ---------------------------------------------------------------------------------------------------------
console.log('\n6. A ratchet\'s filing reference is a frozen-ledger entry or an Issue');
const { parseRef, filingProblem } = require('./_ledger_ref.js');
const LEDGER_SAMPLE = '### #155 duplicate constants\ntext\n### #144 defaults\n';
check('#n, LEGACY-LEDGER-n and a bare number name the frozen ledger; issue:n names an Issue', parseRef('#155').kind === 'ledger' && parseRef('LEGACY-LEDGER-155').n === 155 && parseRef(144).kind === 'ledger' && parseRef('issue:42').kind === 'issue');
check('a legacy entry that exists is sound, one that does not is a dangling reference', filingProblem('#155', LEDGER_SAMPLE) === null && /no entry "### #999"/.test(filingProblem('LEGACY-LEDGER-999', LEDGER_SAMPLE)));
check('an Issue reference needs no ledger heading (a new filing never touches the frozen file)', filingProblem('issue:42', LEDGER_SAMPLE) === null);
check('planted: "#42" is read as the LEGACY ledger, never as Issue 42 (the numberings overlap)', parseRef('#42').kind === 'ledger' && filingProblem('#42', LEDGER_SAMPLE) !== null);
check('planted: free text, an empty reference and issue:0 are not filings', ['soon', '', 'issue:0', 'issue:', 'TODO'].every(r => parseRef(r) === null && filingProblem(r, LEDGER_SAMPLE) !== null));

console.log('\n[Issues-based workflow contract] ' + passed + ' passed, ' + failed + ' failed (of ' + (passed + failed) + ' checks)');
process.exit(failed ? 1 : 0);
