#!/usr/bin/env node
/**
 * verify_temporary_authorization_contract.js -- holds the Temporary Authorization (G-GOVERN-DEVIATION) enforcement in test_harness/tools/ta_check.js.
 *
 * WHAT THE CHARTER REQUIRES, AND WHAT IS PLANTED. A TA is a bounded, operator-authorized, one-time deviation from one named Rule; a request, a generic "yes", an expired grant, an
 * edited date or a widened path must never read as one. Offline and network-free (the application suite stays independent of GitHub): the pure evaluators are run on planted Issue
 * records against the REAL Charter text, so a Rule code or quotation that does not exist cannot pass. Each negative below must be refused for the stated reason; the legitimate
 * bounded TAs and ordinary compliant work must pass; and every protective line of the source is then deleted in turn to prove the planted case turns red (no vacuous green).
 *
 *   negatives: generic assent / missing or non-operator / altered / edited / late approval; missing or invented Rule, missing scope, over-scope; expired but still claimed active;
 *   expiry over seven days; a renewal by editing the dates; a PR outside the TA's scope or not listed; no sunset or a proof that names nothing; a runtime path without automatic sunset;
 *   prohibited waivers (a test, evidence, privacy, a governance Rule); a permanent change; the Charter inside a TA PR; an unlabelled or duplicate record; restoration never verified.
 *   positives: a bounded TA with verified restoration, one with an automatic sunset on a runtime path, a draft awaiting the operator, and a PR relying on no exception.
 *
 * QA round 1 (PR 114, head 112f432) added: the approval digest binds the implementer, the safety constraints and the evidence; an early end is only an observable one (the operator's
 * end comment) and ends the TA; a restoration is verified only by the NAMED verifier, unedited, after the TA ended, with a link to a run/commit/PR; a sunset proof test is RUN before and
 * after expiry (a comment that names the id and date proves nothing); a deviation in a deployed runtime path is refused until the Pages deploy job is gated on the check.
 *
 * NOT COVERED (named): that the online workflow ran (its runs are the evidence); that the code a sunset test exercises really reverts in production (the test's own review is the
 * control); that the deploy job is gated (it is not yet: runtime-path TAs are refused until it is); and who is behind the operator's GitHub login (see the header of ta_check.js).  Exit 0 = contract holds.
 */
'use strict';
const fs = require('fs'), path = require('path'), Module = require('module');
const TA = require('./tools/ta_check.js');
const ROOT = process.env.BTNYC_ROOT ? path.resolve(process.env.BTNYC_ROOT) : path.resolve(__dirname, '..');
let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) { passed++; console.log('  ✓ ' + label); } else { failed++; console.log('  ✗ ' + label + (detail ? ' -- ' + detail : '')); } };
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const charter = TA.readCharter(read('PROJECT_CHARTER.html'));
const NOW = new Date('2026-12-06T12:00:00Z');
const QUOTE = 'Never show a more exact price than the resolved scope and evidence support.';
const OP = 'operator-login';
const ID = 'TA-20261205-01';
const SUNSET_TEST = 'verify_ta_example_sunset.js';
const EXPIRY = '2026-12-08T14:00:00Z';
// planted proof tests, served by a fake runner that follows the protocol: `--ta <id> --at <time>` prints "TA-SUNSET in-force <id>" before expiry and "TA-SUNSET restored <id>" after
const protocolLine = args => { const at = Date.parse(args[args.indexOf('--at') + 1]); return `TA-SUNSET ${at < Date.parse(EXPIRY) ? 'in-force' : 'restored'} ${ID}\n`; };
const SRC = {
  [SUNSET_TEST]: `// ${ID} reverts to the compliant path at ${EXPIRY}\n`, 'verify_other.js': '// nothing relevant\n',
  'verify_comment_only.js': `// ${ID} ${EXPIRY}: a comment that names both and tests nothing\n`,
  'verify_never_restores.js': `// ${ID} ${EXPIRY}\nconsole.log('x');\n`, 'verify_crashes.js': `// ${ID} ${EXPIRY}\n`
};
const RUN = {
  [SUNSET_TEST]: a => ({ status: 0, stdout: protocolLine(a) }), 'verify_other.js': a => ({ status: 0, stdout: protocolLine(a) }), 'verify_comment_only.js': () => ({ status: 0, stdout: 'ok\n' }),
  'verify_never_restores.js': () => ({ status: 0, stdout: `TA-SUNSET in-force ${ID}\n` }), 'verify_crashes.js': a => ({ status: 1, stdout: protocolLine(a) })
};
const tests = { listed: Object.keys(SRC), read: n => SRC[n] === undefined ? null : SRC[n], run: (n, a) => RUN[n] ? RUN[n](a) : null };
const ctx = (extra) => ({ charter, approvers: [OP], now: NOW, tests, deployGated: true, ...extra });

// ---- builders -----------------------------------------------------------------------------------------------------------------------------------------------
const base = (o = {}) => ({
  ta_id: ID, rules: 'R-PRICE-PRECISION', rule_text: QUOTE,
  difference: 'Show the from-price without the "estimate" caveat on one landing variant so the support team can reproduce a customer report; reverted at expiry.',
  paths: 'test_harness/tools/example_tool.js', behavior: 'The example tool only; no customer-facing quote changes, no deployment.',
  prohibited: 'Any other Rule, any quote shown to a customer, tests, evidence, rollback.', activation: '2026-12-05T14:00:00Z', expiry: '2026-12-08T14:00:00Z', end_event: '',
  implementer: 'Claude (workflow lane)', prs: '#500', constraints: 'The application suite stays green; no customer sees the deviation.',
  mechanism: 'verified-restoration', proof_test: '', restoration: 'verifier: reviewer-x. Revert commit abc123 and re-run the price golden master; reviewer-x posts RESTORATION VERIFIED with the run link.',
  evidence: 'PR #500 and the failing report in #499', ...o
});
const bodyOf = f => TA.FIELDS.map(([k, label]) => `### ${label}\n\n${f[k] === '' || f[k] == null ? '_No response_' : f[k]}`).join('\n\n');
const comment = (body, o = {}) => ({ user: { login: o.by || OP }, body, created_at: o.at || '2026-12-05T13:00:00Z', updated_at: o.upd || o.at || '2026-12-05T13:00:00Z' });
const issue = (f, o = {}) => ({ number: o.number || 501, state: o.state || 'open', title: o.title || 'TA: ' + (f.ta_id || ''), labels: o.labels || [{ name: TA.LABEL }], body: bodyOf(f) });
const rec = (f, o = {}) => ({ issue: issue(f, o), comments: o.comments !== undefined ? o.comments : [comment(TA.approvalText(f))] });
const ev = (f, o, c) => TA.evaluateTA(rec(f, o), ctx(c));
const has = (r, re) => r.problems.some(p => re.test(p));
const refused = (r, re) => r.state !== 'active' && has(r, re);

console.log('verify_temporary_authorization_contract.js');

// ---- legitimate ---------------------------------------------------------------------------------------------------------------------------------------------
console.log('\n1. A valid, bounded, approved TA is active; ordinary work needs none');
const good = ev(base());
check('a bounded TA with an independent verifier and the operator\'s exact approval is active with no problems', good.state === 'active' && good.problems.length === 0, JSON.stringify(good.problems));
const rt = base({ paths: 'modules/example_module.js', mechanism: 'automatic-sunset', proof_test: SUNSET_TEST, restoration: '' });
const good2 = ev(rt);
check('a runtime-path TA with an automatic sunset, proved by a listed test that names the TA and its expiry, is active', good2.state === 'active' && good2.problems.length === 0, JSON.stringify(good2.problems));
const okPR = { number: 500, body: 'Reproduce the report.\n\nTemporary Authorization: #501\n', files: ['test_harness/tools/example_tool.js'] };
const load = r => n => (n === 501 ? r : null);
check('a PR that cites the active TA, is listed on it and stays inside its paths may proceed', TA.prGate(okPR, load(rec(base())), ctx()).length === 0);
check('ordinary compliant work cites no TA and needs none', TA.prGate({ number: 7, body: 'Fixes a typo.', files: ['qr.html'] }, () => null, ctx()).length === 0);
check('the template\'s own hint comment is not a claim of reliance', TA.prGate({ number: 7, body: 'x\n<!-- Relying on a Temporary Authorization (G-GOVERN-DEVIATION)? Add a line `Temporary Authorization: #n`. -->', files: ['qr.html'] }, () => null, ctx()).length === 0);
const before = { now: new Date('2026-12-05T13:30:00Z') };
const draftNoAp = TA.evaluateTA(rec(base(), { comments: [] }), ctx(before));
check('a well-formed request still waiting for the operator is a draft: not active, not a standing failure', draftNoAp.state === 'draft');
check('an approved TA before its activation is pending, not active', ev(base(), {}, before).state === 'pending');
check('... and a PR may not rely on a draft', TA.prGate(okPR, load(rec(base(), { comments: [] })), ctx(before)).some(p => /draft|not active/.test(p)));

// ---- the approval -------------------------------------------------------------------------------------------------------------------------------------------
console.log('\n2. A request is not a grant: only the operator\'s exact, unedited approval authorizes');
for (const [name, c] of [['"yes"', 'yes'], ['"go ahead, just do it"', 'go ahead, just do it'], ['"approved"', 'approved']]) {
  const r = TA.evaluateTA(rec(base(), { comments: [comment(c)] }), ctx());
  check(`planted: a generic ${name} from the operator is refused`, refused(r, /no operator approval/) && r.state !== 'active');
}
check('planted: the right text posted by someone who is not an operator login is no approval', refused(TA.evaluateTA(rec(base(), { comments: [comment(TA.approvalText(base()), { by: 'implementer-agent' })] }), ctx()), /no operator approval/));
check('planted: no approval comment at all after activation is invalid (fails closed), not active', (r => r.state === 'invalid' && has(r, /no operator approval/))(TA.evaluateTA(rec(base(), { comments: [] }), ctx())));
check('planted: an approval that omits the Rule and digest does not match', refused(TA.evaluateTA(rec(base(), { comments: [comment(`OPERATOR AUTHORIZES TEMPORARY AUTHORIZATION ${ID}\nplease proceed`)] }), ctx()), /does not restate/));
check('planted: an approval comment edited after posting is void', refused(TA.evaluateTA(rec(base(), { comments: [comment(TA.approvalText(base()), { upd: '2026-12-05T20:00:00Z' })] }), ctx()), /edited after/));
check('planted: approval given after the stated activation cannot authorize a period that began', refused(TA.evaluateTA(rec(base(), { comments: [comment(TA.approvalText(base()), { at: '2026-12-05T18:00:00Z' })] }), ctx()), /after the stated activation/));
const renewed = base({ expiry: '2026-12-10T14:00:00Z' });
check('planted: RENEWAL BY EDITING THE DATES: the approval was for 12-08; moving the expiry to 12-10 voids it', refused(TA.evaluateTA({ issue: issue(renewed), comments: [comment(TA.approvalText(base()))] }, ctx()), /field changed after approval/));
const widened = base({ paths: 'test_harness/tools/example_tool.js\ntest_harness/tools/other_tool.js' });
check('planted: widening the permitted paths after approval voids it', refused(TA.evaluateTA({ issue: issue(widened), comments: [comment(TA.approvalText(base()))] }, ctx()), /field changed after approval/));
check('the digest ignores whitespace and ordering but sees any real change', TA.digestOf(base()) === TA.digestOf(base({ paths: '  test_harness/tools/example_tool.js  \n', behavior: base().behavior.replace(' ', '   ') })) && TA.digestOf(base()) !== TA.digestOf(base({ expiry: '2026-12-08T15:00:00Z' })));

// ---- the record ---------------------------------------------------------------------------------------------------------------------------------------------
console.log('\n3. The record names a real Rule, a bounded scope and honest dates');
check('planted: a missing Rule code is refused', refused(ev(base({ rules: '' })), /field missing|no Charter Rule/));
check('planted: a Rule code the Charter does not contain is refused', refused(ev(base({ rules: 'R-MADE-UP-RULE' })), /not a Rule code of the Charter/));
check('planted: a quotation that is not in the Charter is refused', refused(ev(base({ rule_text: 'Prices may be shown to any precision the page likes whenever convenient.' })), /not found verbatim/));
check('planted: missing scope (no paths) is refused', refused(ev(base({ paths: '' })), /field missing|no permitted path/));
for (const p of ['**', '*', '**/*', '*.js']) check(`planted: over-scope "${p}" is refused`, refused(ev(base({ paths: p })), /over-scoped|matches/));
check('planted: more than twelve paths is over-scoped', refused(ev(base({ paths: Array.from({ length: 13 }, (_, i) => `test_harness/tools/t${i}.js`).join('\n') })), /over-scoped/));
check('planted: a path outside the repository is refused', refused(ev(base({ paths: '../outside.js' })), /not a path inside/));
check('planted: a TA may not cover the Charter file', refused(ev(base({ paths: 'PROJECT_CHARTER.html' })), /cannot cover PROJECT_CHARTER/));
check('planted: expiry more than seven days after activation is refused', refused(ev(base({ expiry: '2026-12-13T14:00:00Z' })), /more than seven calendar days/) && refused(ev(base({ expiry: '2026-12-12T14:00:01Z' })), /more than seven calendar days/));
check('an expiry exactly seven days out is allowed (the maximum, not over it)', !has(ev(base({ expiry: '2026-12-12T14:00:00Z' })), /seven/));
check('planted: expiry not after activation, and a local-time or date-only stamp, are refused', refused(ev(base({ expiry: '2026-12-05T14:00:00Z' })), /not after activation/) && refused(ev(base({ expiry: '2026-12-08' })), /UTC ISO/) && refused(ev(base({ activation: '2026-12-05T14:00:00-05:00' })), /UTC ISO/));
check('planted: a malformed TA id is refused', refused(ev(base({ ta_id: 'ta-1' })), /identifier must look like/));
check('planted: placeholder answers ("TBD", "n/a", "yes") are not answers', ['difference', 'prohibited', 'constraints'].every(k => refused(ev(base({ [k]: k === 'prohibited' ? 'yes' : 'TBD' })), /not a real answer/)));
check('planted: a record without the Charter label is reported and cannot be active', (r => r.state !== 'active' && has(r, /not labelled/))(ev(base(), { labels: [] })));
check('planted: an Issue that presents itself as a TA with no label is reported by the whole-repository check', TA.checkAll([issue(base(), { labels: [], number: 9 })], []).some(p => /#9 looks like a Temporary Authorization/.test(p)) && TA.checkAll([{ number: 3, state: 'open', title: 'Fix the task list', labels: [], body: '' }], []).length === 0);
check('planted: two records with one TA id are refused', TA.checkAll([], [{ id: ID, number: 1 }, { id: ID, number: 2 }]).some(p => /one id, one record/.test(p)));

// ---- not waivable -------------------------------------------------------------------------------------------------------------------------------------------
console.log('\n4. What a TA can never waive, and the difference between temporary and permanent');
for (const code of ['G-GOVERN-OVERRIDE', 'G-GOVERN-DEVIATION', 'R-TEST-CANFAIL', 'R-SYSTEM-GATEBYPASS', 'R-INVARIANT-REDTEST']) check(`planted: ${code} cannot be waived by a TA`, refused(ev(base({ rules: code })), /cannot be waived/));
for (const [why, text] of [['a test', 'Skip the test suite for this release so the page ships.'], ['evidence', 'Hide the failing result from the gate output until Monday.'], ['privacy', 'Bypass the privacy review for the contact form.'], ['rollback', 'Waive the rollback step because it is slow.'], ['a price', 'Falsify the price shown so it matches the older quote.']]) check(`planted: a difference that waives ${why} is refused`, refused(ev(base({ difference: text })), /not waivable/));
for (const text of ['Make this permanent going forward.', 'Amend the Rule so all future quotes may omit the caveat.', 'Rewrite the rule text.']) check(`planted: "${text.slice(0, 30)}…" is a permanent change, not a TA`, refused(ev(base({ difference: text + ' Needed because of the report.' })), /permanent or amending/));
check('planted: a PR that carries a TA and also changes the Charter is refused', TA.prGate({ number: 500, body: 'Temporary Authorization: #501', files: ['test_harness/tools/example_tool.js', 'PROJECT_CHARTER.html'] }, load(rec(base())), ctx()).some(p => /cannot change the Charter/.test(p)));
check('planted: a Charter change justified as an exception, with no TA, is refused', TA.prGate({ number: 8, body: 'Temporary exception to the Rule while we ship.', files: ['PROJECT_CHARTER.html'] }, () => null, ctx()).length > 0);

// ---- sunset -------------------------------------------------------------------------------------------------------------------------------------------------
console.log('\n5. A real sunset or a verified restoration, never a red flag alone');
check('planted: a runtime path with verified-restoration instead of an automatic sunset is refused', refused(ev(base({ paths: 'qr.html' })), /needs automatic-sunset/));
for (const p of ['modules/', 'api/', 'btnyc.json']) check(`planted: ${p} is a runtime path`, TA.touchesRuntime([p === 'modules/' ? 'modules/x.js' : p === 'api/' ? 'api/x.js' : p]));
check('planted: automatic-sunset with no proof test is refused', refused(ev(base({ paths: 'modules/example_module.js', mechanism: 'automatic-sunset', proof_test: '', restoration: '' })), /needs a proof test/));
check('planted: a proof test that is not a listed, existing test is refused', refused(ev(base({ paths: 'modules/example_module.js', mechanism: 'automatic-sunset', proof_test: 'verify_missing.js', restoration: '' })), /not a listed, existing test/));
check('planted: a listed test that does not name this TA and its expiry proves nothing', refused(ev(base({ paths: 'modules/example_module.js', mechanism: 'automatic-sunset', proof_test: 'verify_other.js', restoration: '' })), /proves nothing/));
check('planted: verified-restoration without a verifier and steps is refused', refused(ev(base({ restoration: '' })), /needs an independent verifier/));
check('planted: a verifier who is the implementer is not independent', refused(ev(base({ implementer: 'reviewer-x', restoration: 'verifier: reviewer-x. Revert the commit and re-run the golden master end to end.' })), /independent/));
check('planted: a mechanism that is neither is refused', refused(ev(base({ mechanism: 'we will remember' })), /must be automatic-sunset or verified-restoration/));

// ---- expiry -------------------------------------------------------------------------------------------------------------------------------------------------
console.log('\n6. After expiry the original Rule governs: a stale record fails closed');
const late = { now: new Date('2026-12-09T09:00:00Z') };
const exOpen = ev(base(), {}, late);
check('planted: expired but still open is reported as a failure, never honoured', exOpen.state === 'expired' && has(exOpen, /expired but the Issue is still open/));
check('planted: an expired TA cannot be relied on by a PR', TA.prGate(okPR, load(rec(base())), ctx(late)).some(p => /is expired, not active/.test(p)));
check('planted: expired, closed, but restoration never verified is a failure', (r => r.state === 'expired' && has(r, /RESTORATION VERIFIED/))(TA.evaluateTA(rec(base(), { state: 'closed' }), ctx(late))));
const verified = [comment(TA.approvalText(base())), comment('RESTORATION VERIFIED https://github.com/o/r/actions/runs/9', { by: 'reviewer-x', at: '2026-12-08T15:00:00Z' })];
check('closed after expiry with the verifier\'s evidence is clean history, not a problem', (r => r.state === 'expired' && r.problems.length === 0)(TA.evaluateTA(rec(base(), { state: 'closed', comments: verified }), ctx(late))));
const exAuto = ev(rt, { state: 'closed' }, late);
check('an automatic-sunset TA closed after expiry needs no further restoration comment', exAuto.state === 'expired' && exAuto.problems.length === 0);
check('planted: a TA closed before it began is withdrawn, not active, and not relied on', (r => r.state === 'withdrawn' && TA.prGate(okPR, () => rec(base(), { state: 'closed' }), ctx()).length > 0)(ev(base(), { state: 'closed' })));

// ---- the release gate ---------------------------------------------------------------------------------------------------------------------------------------
console.log('\n7. The release gate (a pull request) and the view a fresh agent reads');
check('planted: a PR outside the TA\'s paths is refused', TA.prGate({ ...okPR, files: ['test_harness/tools/example_tool.js', 'qr.html'] }, load(rec(base())), ctx()).some(p => /qr\.html is outside the scope/.test(p)));
check('planted: a PR the TA does not list cannot rely on it', TA.prGate({ ...okPR, number: 777 }, load(rec(base())), ctx()).some(p => /does not list this PR/.test(p)));
check('planted: a PR that cites a TA Issue that does not exist is refused', TA.prGate(okPR, () => null, ctx()).some(p => /does not exist/.test(p)));
check('planted: a PR that claims a particular TA (its id, "TA #12", "Temporary Authorization #12") without the citing line is an undisclosed exception', ['Relying on TA-20261205-01 as the operator agreed.', 'Covered by TA #12.', 'Per Temporary Authorization #12, skip the caveat.'].every(b => TA.prGate({ number: 5, body: b, files: ['qr.html'] }, () => null, ctx()).some(p => /no "Temporary Authorization: #<issue>" line/.test(p))));
check('regression: a PR that merely discusses or implements the mechanism is not a claim (it must not trip its own gate)', TA.prGate({ number: 114, body: 'Adds the form. A PR may rely on a Temporary Authorization only through the line `Temporary Authorization: #n`; no TA exists or is requested by this PR.', files: ['test_harness/tools/ta_check.js'] }, () => null, ctx()).length === 0);
check('planted: citing an invalid TA (generic approval) is refused for the PR', TA.prGate(okPR, load(rec(base(), { comments: [comment('yes')] })), ctx()).length > 0);
const sum = TA.summarize([ev(base()), ev(rt, { number: 502 }, late), ev(base({ ta_id: 'TA-20261001-01', activation: '2026-10-01T00:00:00Z', expiry: '2026-10-03T00:00:00Z' }), { number: 503, state: 'closed' }, late)].map((e, i) => e), NOW.getTime(), 30);
check('the derived view lists the active TA first and leaves out one expired more than the window ago', sum.length >= 1 && sum[0].state === 'active' && sum[0].id === ID && !sum.some(r => r.number === 503 && r.state === 'expired'));
check('the retrieval view carries what a fresh agent needs: id, Rule, window, mechanism', ['id', 'rules', 'from', 'until', 'mechanism'].every(k => k in sum[0]));

// ---- form, workflow, documentation agree with the parser ---------------------------------------------------------------------------------------------------
console.log('\n8. The form, the workflow and the instructions agree with the checker');
const form = read('.github/ISSUE_TEMPLATE/temporary-authorization.yml'), wf = read('.github/workflows/temporary-authorization.yml');
check('the form carries every field the parser reads, under the same heading', TA.FIELDS.every(([k, label]) => form.includes(`label: "${label}"`) && form.includes(`id: ${k}\n`)));
check('the form carries the Charter label and says it grants nothing', /labels:\s*\[temporary-authorization\]/.test(form) && /grants nothing/.test(form));
check('the form is valid YAML where it matters: every description, label and title is a JSON-quoted scalar (an unquoted ": " breaks the whole form)', form.split('\n').filter(l => /^\s*(description|label|title):/.test(l)).every(l => { const v = l.replace(/^\s*\w+:\s*/, ''); try { return typeof JSON.parse(v) === 'string'; } catch (e) { return false; } }));
check('regression: an Issue that merely discusses Temporary Authorizations is not mistaken for one (the standing check must not fail on ordinary work)', !TA.looksLikeTA({ number: 112, state: 'open', title: 'Implement Temporary Authorization (G-GOVERN-DEVIATION) Issue contract, CI gate and expiry restoration', body: 'Refs PR #111. TA-20261205-01 is only an example id.' }) && TA.looksLikeTA({ number: 9, state: 'open', title: 'TA: price caveat', body: '' }) && TA.looksLikeTA({ number: 9, state: 'open', title: 'x', body: '### TA identifier\n\nTA-20261205-01' }));
check('the form cannot self-grant: it has no approval field', !/id:\s*(approval|authorized|approved)/.test(form));
check('a round trip: a body the form would render parses back to its fields', (f => TA.FIELDS.every(([k]) => (TA.parseFields(bodyOf(f))[k] || '') === (f[k] || '').trim()))(base()));
check('the online check is read-only, hourly, runs on issue/comment/PR events, and gates PRs', /contents: read/.test(wf) && !/(contents|issues|pull-requests): write/.test(wf) && /cron:\s*"\d+ \* \* \* \*"/.test(wf) && /issue_comment:/.test(wf) && /ta_check\.js --pr/.test(wf));
check('the online check is not part of the network-independent application suite', !/ta_check\.js/.test(read('.github/workflows/application-suite.yml')));
check('the PR template tells an author how to cite a TA', /Temporary Authorization: #/.test(read('.github/pull_request_template.md')));
check('CLAUDE.md names the TA rule: no TA without the operator\'s exact approval', /temporary-authorization/.test(read('CLAUDE.md')) && /ta_check\.js/.test(read('CLAUDE.md')));
check('no register of TAs exists: the Issue is the only authored record', !fs.existsSync(path.join(ROOT, 'TEMPORARY_AUTHORIZATIONS.md')) && !fs.existsSync(path.join(ROOT, 'temporary_authorizations.json')));

// ---- the CLI end to end, against a fake `gh` serving canned GitHub responses --------------------------------------------------------------------------------
console.log('\n9. The command line, end to end (a fake gh serves canned REST responses; no network)');
{
  const os = require('os'), cp = require('child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ta-cli-')), day = 86400000, t0 = Date.now();
  const iso = ms => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z');
  const live = base({ activation: iso(t0 - day), expiry: iso(t0 + 2 * day) });
  const world = (comments, files) => ({
    'repos/o/r': { owner: { login: OP } },
    'repos/o/r/issues?state=all&labels=temporary-authorization': [issue(live)], 'repos/o/r/issues?state=open': [issue(live)],
    'repos/o/r/issues/501': issue(live), 'repos/o/r/issues/501/comments': comments,
    'repos/o/r/pulls/500': { body: 'Reproduce.\n\nTemporary Authorization: #501\n' }, 'repos/o/r/pulls/500/files': files.map(filename => ({ filename }))
  });
  fs.writeFileSync(path.join(dir, 'gh'), '#!/usr/bin/env node\nconst fs=require("fs");const w=JSON.parse(fs.readFileSync(process.env.FAKE_GH_WORLD,"utf8"));const q=process.argv[3]||"";const u=q.replace(/[?&](per_page|page)=\\d+/g,"").replace(/^([^?]*)&/,"$1?");const key=Object.keys(w).find(k=>k===u);if(!key){process.stderr.write("fake gh: no route for "+u+"\\n");process.exit(1)}const v=w[key];process.stdout.write(JSON.stringify(Array.isArray(v)&&new URLSearchParams(q.split("?")[1]||"").get("page")>1?[]:v));\n', { mode: 0o755 });
  const run = (w, args) => { const f = path.join(dir, 'w.json'); fs.writeFileSync(f, JSON.stringify(w)); return cp.spawnSync(process.execPath, [path.join(__dirname, 'tools', 'ta_check.js'), ...args], { encoding: 'utf8', env: { ...process.env, PATH: dir + path.delimiter + process.env.PATH, FAKE_GH_WORLD: f, GITHUB_REPOSITORY: 'o/r' } }); };
  const good = [comment(TA.approvalText(live), { at: iso(t0 - day - 3600000) })];
  const r1 = run(world(good, ['test_harness/tools/example_tool.js']), []);
  check('standing check: one valid, approved, in-window TA passes and is reported active', r1.status === 0 && /1 active \(TA-20261205-01\)/.test(r1.stdout), r1.stdout + r1.stderr);
  const r2 = run(world(good, ['test_harness/tools/example_tool.js']), ['list', '--json']);
  check('list: the retrieval view reports the TA active with its Rule and window', r2.status === 0 && (rows => rows.length === 1 && rows[0].state === 'active' && rows[0].rules[0] === 'R-PRICE-PRECISION')(JSON.parse(r2.stdout)), r2.stdout + r2.stderr);
  const r3 = run(world(good, ['test_harness/tools/example_tool.js']), ['--pr', '500']);
  check('release gate: a PR citing it, listed and in scope, passes', r3.status === 0 && /^ok: PR #500/m.test(r3.stdout), r3.stdout + r3.stderr);
  const r4 = run(world(good, ['test_harness/tools/example_tool.js', 'qr.html']), ['--pr', '500']);
  check('planted: the same PR touching qr.html is refused with a non-zero exit', r4.status === 1 && /qr\.html is outside the scope/.test(r4.stdout), r4.stdout + r4.stderr);
  const r5 = run(world([comment('yes, go ahead')], ['test_harness/tools/example_tool.js']), []);
  check('planted: with only a generic "yes" the standing check FAILS CLOSED (non-zero) and says why', r5.status === 1 && /no operator approval/.test(r5.stdout), r5.stdout + r5.stderr);
  const r6 = run(world([comment(TA.approvalText(live), { by: 'implementer-agent', at: iso(t0 - day - 3600000) })], ['test_harness/tools/example_tool.js']), ['--pr', '500']);
  check('planted: the gate refuses a PR whose TA is approved only by a non-operator login', r6.status === 1 && /may not rely/.test(r6.stdout), r6.stdout + r6.stderr);
  const draftF = base({ activation: iso(t0 + day), expiry: iso(t0 + 3 * day) });
  const w7 = world([], ['x']); w7['repos/o/r/issues/501'] = issue(draftF); w7['repos/o/r/issues?state=all&labels=temporary-authorization'] = [issue(draftF)]; w7['repos/o/r/issues?state=open'] = [issue(draftF)];
  const r7 = run(w7, ['digest', '501']);
  check('digest: prints the exact approval the operator pastes, equal to what the checker will later demand', r7.status === 0 && r7.stdout.includes(TA.approvalText(draftF)), r7.stdout + r7.stderr);
  const r8 = run(w7, []);
  check('a well-formed request still awaiting the operator does not turn the standing check red', r8.status === 0, r8.stdout + r8.stderr);
  const expired = base({ activation: iso(t0 - 3 * day), expiry: iso(t0 - day) });
  const w9 = world([comment(TA.approvalText(expired), { at: iso(t0 - 3 * day - 3600000) })], ['x']); w9['repos/o/r/issues?state=all&labels=temporary-authorization'] = [issue(expired)]; w9['repos/o/r/issues?state=open'] = [issue(expired)];
  const r9 = run(w9, []);
  check('planted: an expired TA still open fails the standing check (the original Rule governs; a stale record is not honoured)', r9.status === 1 && /expired but the Issue is still open/.test(r9.stdout), r9.stdout + r9.stderr);
  fs.rmSync(dir, { recursive: true, force: true });
}

// ---- QA round 1 falsifiers ----------------------------------------------------------------------------------------------------------------------------------
console.log('\n11. QA round 1 (PR 114): fields the operator approved cannot change; an early end is observable; a restoration has an identity; a sunset is run, not read');
for (const [what, edit] of [['the accountable implementer', { implementer: 'Somebody Else (other lane)' }], ['the test and customer-safety constraints', { constraints: 'None needed; the suite may be red while this runs.' }], ['the evidence the approval rested on', { evidence: 'PR #500 and an unrelated link, #499 removed' }]]) {
  check(`planted: editing ${what} after approval voids the approval`, refused(TA.evaluateTA({ issue: issue(base(edit)), comments: [comment(TA.approvalText(base()))] }, ctx()), /field changed after approval/));
}
check('the digest changes with each of those three fields', ['implementer', 'constraints', 'evidence'].every(k => TA.digestOf(base()) !== TA.digestOf(base({ [k]: base()[k] + ' (changed)' }))));
// the early end
for (const text of ['when the release ships', 'after the support call', 'a fix lands, maybe']) check(`planted: a free-text early end ("${text}") is refused: nothing could observe it`, refused(ev(base({ end_event: text })), /early end event must be/));
check('the observable early-end values are accepted (empty, none, issue-closed, operator-end)', ['', 'none', 'issue-closed', 'operator-end'].every(v => ev(base({ end_event: v })).state === 'active'));
const endText = `OPERATOR ENDS TEMPORARY AUTHORIZATION ${ID}`;
const withEnd = (c, o) => TA.evaluateTA(rec(base(), { comments: [comment(TA.approvalText(base())), c] }), ctx(o));
check('planted: the operator\'s end comment ends the TA at once: withdrawn, not active, and a PR cannot rely on it', (r => r.state === 'withdrawn' && TA.prGate(okPR, load({ issue: issue(base()), comments: [comment(TA.approvalText(base())), comment(endText, { at: '2026-12-06T08:00:00Z' })] }), ctx()).some(p => /withdrawn, not active/.test(p)))(withEnd(comment(endText, { at: '2026-12-06T08:00:00Z' }))));
check('an end comment from someone who is not the operator ends nothing', withEnd(comment(endText, { by: 'implementer-agent', at: '2026-12-06T08:00:00Z' })).state === 'active');
check('an end comment that was edited ends nothing (the same rule as the approval)', withEnd(comment(endText, { at: '2026-12-06T08:00:00Z', upd: '2026-12-06T09:00:00Z' })).state === 'active');
check('an end comment naming another TA ends nothing', withEnd(comment(endText.replace('-01', '-02'), { at: '2026-12-06T08:00:00Z' })).state === 'active');
check('an end comment posted before the approval ends nothing (it cannot pre-cancel a grant)', TA.evaluateTA(rec(base(), { comments: [comment(endText, { at: '2026-12-05T12:00:00Z' }), comment(TA.approvalText(base()))] }), ctx()).state === 'active');
// restoration identity and timing
const goodLink = 'RESTORATION VERIFIED https://github.com/o/r/actions/runs/9';
const restored = (c, o) => TA.evaluateTA(rec(base(), { state: 'closed', comments: [comment(TA.approvalText(base())), c] }), ctx({ ...late, ...o }));
check('a restoration by the named verifier, unedited, after expiry, with a run link is clean history', restored(comment(goodLink, { by: 'reviewer-x', at: '2026-12-08T15:00:00Z' })).problems.length === 0);
check('planted: RESTORATION VERIFIED from someone who is not the named verifier does not count', has(restored(comment(goodLink, { by: 'implementer-agent', at: '2026-12-08T15:00:00Z' })), /RESTORATION VERIFIED/));
check('planted: not even the operator login can stand in for the named verifier', has(restored(comment(goodLink, { by: OP, at: '2026-12-08T15:00:00Z' })), /RESTORATION VERIFIED/));
check('planted: a verification posted before the TA ended (before restoration could have happened) does not count', has(restored(comment(goodLink, { by: 'reviewer-x', at: '2026-12-07T10:00:00Z' })), /RESTORATION VERIFIED/));
check('planted: a verification with no link to a run, commit or PR does not count', ['RESTORATION VERIFIED looks fine to me', 'RESTORATION VERIFIED see #12', 'RESTORATION VERIFIED https://example.com/proof'].every(t => has(restored(comment(t, { by: 'reviewer-x', at: '2026-12-08T15:00:00Z' })), /RESTORATION VERIFIED/)));
check('planted: an edited verification does not count', has(restored(comment(goodLink, { by: 'reviewer-x', at: '2026-12-08T15:00:00Z', upd: '2026-12-09T08:00:00Z' })), /RESTORATION VERIFIED/));
check('after an early operator end, the verification counts from the end, not from the expiry', (r => r.problems.length === 0)(TA.evaluateTA(rec(base(), { state: 'closed', comments: [comment(TA.approvalText(base())), comment(endText, { at: '2026-12-06T08:00:00Z' }), comment(goodLink, { by: 'reviewer-x', at: '2026-12-06T10:00:00Z' })] }), ctx(late))));
check('planted: verified-restoration with no verifier login named is refused', refused(ev(base({ restoration: 'Revert commit abc123 and re-run the price golden master; somebody confirms with a run link.' })), /needs an independent verifier/));
check('the verifier is compared as a login, not a substring: a verifier whose name merely appears in the implementer\'s is still independent', !has(ev(base({ implementer: 'reviewer-xavier (lane)', restoration: 'verifier: reviewer-x. Revert commit abc123 and re-run the price golden master end to end.' })), /independent of the implementer/));
// the sunset is run
const auto = (proof, o) => ev(base({ paths: 'modules/example_module.js', mechanism: 'automatic-sunset', proof_test: proof, restoration: '' }), o);
check('the honest proof test (in force before expiry, restored after) is accepted', auto(SUNSET_TEST).state === 'active');
check('planted: a COMMENT-ONLY proof test that names the TA id and the expiry but demonstrates nothing is refused', refused(auto('verify_comment_only.js'), /did not demonstrate "in-force"/));
check('planted: a proof test that never restores (still in force after expiry) is refused', refused(auto('verify_never_restores.js'), /did not demonstrate "restored"/));
check('planted: a proof test that exits non-zero is refused', refused(auto('verify_crashes.js'), /did not demonstrate/));
check('planted: a checker that cannot execute tests leaves the sunset unproven (fail closed)', refused(TA.evaluateTA(rec(base({ paths: 'modules/example_module.js', mechanism: 'automatic-sunset', proof_test: SUNSET_TEST, restoration: '' })), { ...ctx(), tests: { listed: tests.listed, read: tests.read } }), /cannot be executed here/));
{ // the real runner, against real files: a protocol-following test, a comment-only test, and a test that is not listed
  const os = require('os'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ta-sunset-')); fs.mkdirSync(path.join(dir, 'test_harness'));
  const arg = `const a=process.argv,at=Date.parse(a[a.indexOf('--at')+1]);`;
  fs.writeFileSync(path.join(dir, 'test_harness', 'verify_real_sunset.js'), `// ${ID} ${EXPIRY}\n${arg}\nconst inForce = at < Date.parse('${EXPIRY}');\nconsole.log('TA-SUNSET ' + (inForce ? 'in-force' : 'restored') + ' ${ID}');\n`);
  fs.writeFileSync(path.join(dir, 'test_harness', 'verify_real_comment.js'), `// ${ID} ${EXPIRY} -- names both, runs nothing\n`);
  fs.writeFileSync(path.join(dir, 'test_harness', 'verify_unlisted.js'), `// ${ID} ${EXPIRY}\nconsole.log('TA-SUNSET in-force ${ID}');\n`);
  const listed = ['verify_real_sunset.js', 'verify_real_comment.js'], runner = TA.testRunner(dir, listed), real = { listed, ...runner };
  const realEv = proof => TA.evaluateTA(rec(base({ paths: 'modules/example_module.js', mechanism: 'automatic-sunset', proof_test: proof, restoration: '' })), { ...ctx(), tests: real });
  check('the real runner executes a listed proof test twice and accepts one that follows the protocol', realEv('verify_real_sunset.js').state === 'active', JSON.stringify(realEv('verify_real_sunset.js').problems));
  check('planted: the real runner refuses a file that only names the id and the expiry', refused(realEv('verify_real_comment.js'), /did not demonstrate/));
  check('the real runner never executes a test that is not listed', runner.run('verify_unlisted.js', ['--ta', ID, '--at', '2026-12-07T00:00:00Z']) === null);
  fs.rmSync(dir, { recursive: true, force: true });
}
// the deploy gate
check('planted: a deviation in a deployed runtime path is refused until the Pages deploy job is gated on this check', (r => r.state !== 'active' && has(r, /deploy job is not gated/))(TA.evaluateTA(rec(rt), ctx({ deployGated: false }))));
check('... and a PR cannot rely on it either', TA.prGate({ ...okPR, files: ['modules/example_module.js'] }, load(rec(rt)), ctx({ deployGated: false })).some(p => /not gated|not active/.test(p)));
check('a non-runtime TA does not need the deploy gate', ev(base(), {}, { deployGated: false }).state === 'active');
check('the Pages workflow is not gated on this check today, and the checker says so (the standing limit, stated and not hidden)', !/ta_check\.js/.test(read('.github/workflows/jekyll-gh-pages.yml')));

// ---- mutations ----------------------------------------------------------------------------------------------------------------------------------------------
console.log('\n10. Mutations: delete each protective line and the planted case must turn red');
const srcPath = path.join(__dirname, 'tools', 'ta_check.js'), src = fs.readFileSync(srcPath, 'utf8');
const mutant = (from, to) => { if (!src.includes(from)) return null; const m = new Module(srcPath, null); m.filename = srcPath; m.paths = Module._nodeModulePaths(path.dirname(srcPath)); m._compile(src.replace(from, to), srcPath); return m.exports; };
const accepts = (M, f, o, c) => { const r = M.evaluateTA(rec(f, o), ctx(c)); return r.state === 'active' && r.problems.length === 0; };
const accepted = (M, r, c) => { const x = M.evaluateTA(r, ctx(c)); return x.state === 'active' && x.problems.length === 0; };
const MUT = [
  ['approval digest not compared (a renewal by editing the dates would stand)', "if (body !== want) {", 'if (false) {', M => accepted(M, { issue: issue(renewed), comments: [comment(TA.approvalText(base()))] })],
  ['any commenter counts as the operator', "approvers.includes((c.user || {}).login) &&", '', M => accepted(M, { issue: issue(base()), comments: [comment(TA.approvalText(base()), { by: 'implementer-agent' })] })],
  ['an edited approval comment still counts', "if (editedAfter(c)) {", 'if (false) {', M => accepted(M, { issue: issue(base()), comments: [comment(TA.approvalText(base()), { upd: '2026-12-05T20:00:00Z' })] })],
  ['seven-day maximum not enforced', 'exp - act > MAX_MS', 'false', M => accepts(M, base({ expiry: '2026-12-20T14:00:00Z' }))],
  ['an expired but open TA is honoured', "if (open) P.push('expired but the Issue is still open", "if (false) P.push('expired but the Issue is still open", M => M.evaluateTA(rec(rt), ctx(late)).problems.length === 0],
  ['non-waivable Rules not blocked', 'const nw = NON_WAIVABLE.find(([re]) => re.test(r));', 'const nw = null;', M => accepts(M, base({ rules: 'R-TEST-CANFAIL' }))],
  ['waiver wording not detected', 'for (const [re, why] of WAIVER_WORDS) if (re.test(work))', 'for (const [re, why] of []) if (re.test(work))', M => accepts(M, base({ difference: 'Skip the test suite for this release so the page ships.' }))],
  ['runtime paths do not need an automatic sunset', "if (touchesRuntime(paths) && mech !== 'automatic-sunset')", 'if (false)', M => accepts(M, base({ paths: 'qr.html' }))],
  ['the label is not required', 'if (!labelled) P.push(', 'if (false) P.push(', M => accepts(M, base(), { labels: [] })],
  ['the Rule text is not checked against the Charter', 'if (quote && (quote.length < 20 || !ctx.charter.text.includes(quote)))', 'if (false)', M => accepts(M, base({ rule_text: 'Prices may be shown to any precision the page likes whenever convenient.' }))],
  ['an invented Rule code is accepted', 'if (!ctx.charter.codes.has(r))', 'if (false)', M => accepts(M, base({ rules: 'R-MADE-UP-RULE' }))],
  ['the sunset proof test need not name the TA', "else if (!src.includes(id) || !src.includes(norm(f.expiry)))", 'else if (false)', M => accepts(M, { ...rt, proof_test: 'verify_other.js' })],
  ['permanent-change wording is not detected', 'if (PERMANENT.test(work))', 'if (false)', M => accepts(M, base({ difference: 'Make this permanent going forward. Needed because of the report.' }))],
  ['over-scoped paths are accepted', 'p.push(`"${g}" matches (nearly) everything: over-scoped`);', '0;', M => accepts(M, base({ paths: '**/*' }))],
  ['the PR scope is not checked', "else if (!paths.some(g => pathMatches(g, file)))", 'else if (false)', M => M.prGate({ ...okPR, files: ['qr.html'] }, load(rec(base())), ctx()).length === 0],
  ['the PR need not be listed on the TA', "if (!prs.includes(pr.number))", 'if (false)', M => M.prGate({ ...okPR, number: 777 }, load(rec(base())), ctx()).length === 0],
  ['the explicit Charter refusal is dropped (the scope check remains as a second guard)', "if (/(^|\\/)PROJECT_CHARTER\\.html$/.test(file)) P.push(`this PR changes", "if (false) P.push(`this PR changes", M => M.prGate({ number: 500, body: 'Temporary Authorization: #501', files: ['test_harness/tools/example_tool.js', 'PROJECT_CHARTER.html'] }, load(rec(base())), ctx()).every(p => !/cannot change the Charter/.test(p))],
  ['restoration need not be verified after expiry', "if (!ver) P.push(", 'if (false) P.push(', M => M.evaluateTA(rec(base(), { state: 'closed' }), ctx(late)).problems.length === 0]
  ,['the digest no longer binds implementer, constraints and evidence', "implementer: norm(f.implementer), constraints: norm(f.constraints), evidence: norm(f.evidence)", "_nothing: 0", M => accepted(M, { issue: issue(base({ constraints: 'None needed; the suite may be red while this runs.' })), comments: [comment(M.approvalText(base()))] })]
  ,['a free-text early end is accepted', "if (!END_EVENTS.includes(norm(f.end_event).toLowerCase()))", "if (false)", M => accepts(M, base({ end_event: 'when the release ships' }))]
  ,['the operator\'s end comment is ignored', "else if (ended && now < exp) state = 'withdrawn';", "", M => M.evaluateTA(rec(base(), { comments: [comment(TA.approvalText(base())), comment(`OPERATOR ENDS TEMPORARY AUTHORIZATION ${ID}`, { at: '2026-12-06T08:00:00Z' })] }), ctx()).state === 'active']
  ,['any commenter can verify the restoration', "String((c.user || {}).login || '').toLowerCase() === who", "true", M => M.evaluateTA(rec(base(), { state: 'closed', comments: [comment(TA.approvalText(base())), comment('RESTORATION VERIFIED https://github.com/o/r/actions/runs/9', { by: 'implementer-agent', at: '2026-12-08T15:00:00Z' })] }), ctx(late)).problems.length === 0]
  ,['a verification may be posted before the TA ended', "Date.parse(c.created_at) >= from)", "true)", M => M.evaluateTA(rec(base(), { state: 'closed', comments: [comment(TA.approvalText(base())), comment('RESTORATION VERIFIED https://github.com/o/r/actions/runs/9', { by: 'reviewer-x', at: '2026-12-07T10:00:00Z' })] }), ctx(late)).problems.length === 0]
  ,['a verification needs no evidence link', "EVIDENCE_URL_RE.test(String(c.body || '')) && who", "who", M => M.evaluateTA(rec(base(), { state: 'closed', comments: [comment(TA.approvalText(base())), comment('RESTORATION VERIFIED looks fine', { by: 'reviewer-x', at: '2026-12-08T15:00:00Z' })] }), ctx(late)).problems.length === 0]
  ,['the sunset proof test is not run (the strings alone are enough)', "else if (!Number.isNaN(exp)) {\n        // behavioural proof", "else if (false) {\n        // behavioural proof", M => accepts(M, { ...rt, proof_test: 'verify_comment_only.js' })]
  ,['a runtime-path deviation does not need the deploy gate', "if (touchesRuntime(paths) && ctx.deployGated !== true)", "if (false)", M => M.evaluateTA(rec(rt), ctx({ deployGated: false })).state === 'active']
];
for (const [name, from, to, bad] of MUT) {
  const M = mutant(from, to);
  check(`mutation: ${name} -> the planted case is no longer refused`, M !== null && bad(M) === true, M === null ? 'the line to delete was not found in ta_check.js (the mutation is stale)' : '');
}

console.log('\n[Temporary Authorization contract] ' + passed + ' passed, ' + failed + ' failed (of ' + (passed + failed) + ' checks)');
process.exit(failed ? 1 : 0);
