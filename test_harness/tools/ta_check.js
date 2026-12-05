#!/usr/bin/env node
/**
 * ta_check.js -- Temporary Authorization (G-GOVERN-DEVIATION) enforcement. Stdlib only. The Issue is the ONLY authored record; everything here is read from GitHub and derived.
 *
 *   node test_harness/tools/ta_check.js                 online, read-only: every TA record is valid, and none is claimed active past its expiry (fails closed)
 *   node test_harness/tools/ta_check.js --pr 123         the release gate for one pull request: it may rely on a TA only if the TA is valid, approved, active, in scope and has a sunset
 *   node test_harness/tools/ta_check.js list [--days 30] active, pending and recently expired TAs, derived from the Issues (the retrieval view; no register is kept)
 *   node test_harness/tools/ta_check.js digest 123       prints the exact approval comment the operator pastes on TA Issue 123 (it binds the approval to the fields as they are now)
 *
 * WHAT IS CHECKED. The form (.github/ISSUE_TEMPLATE/temporary-authorization.yml) REQUESTS; it grants nothing. A TA exists only when ALL hold:
 *   - the Issue carries every field, each real (no placeholder, no bare "yes"), naming Charter Rule code(s) that exist and a verbatim quotation of that Rule's text;
 *   - the Rule is not one a TA can never waive (the Charter itself, governance, test integrity, evidence, gate bypass, security) and the text does not read as a permanent change;
 *   - the paths are bounded (no wildcard over everything; never the Charter) and the dates are UTC with expiry at most seven days after activation;
 *   - an operator-login comment, unedited, restates the TA id, Rule code(s), activation, expiry and a DIGEST of the material fields. Editing any of them afterwards (a new expiry, a
 *     wider path) changes the digest, so a renewal "by editing the dates" is not authorized. A generic assent matches none of this;
 *   - the digest also binds the implementer, the test and customer-safety constraints and the evidence, so none can be changed after approval;
 *   - an early end is only an observable one: the operator's `OPERATOR ENDS TEMPORARY AUTHORIZATION <id>` comment (or closing the Issue); free-text end conditions are refused;
 *   - the sunset is real: runtime paths (qr.html, modules/, api/, btnyc.json) need `automatic-sunset` backed by a listed test that this check RUNS before and after the expiry; anything else may use
 *     `verified-restoration`, which needs an independent verifier login and, after the TA ends, that login's unedited `RESTORATION VERIFIED <link>` comment (a red CI flag alone restores nothing).
 *     Until the Pages deploy job is gated on this check, a TA over a runtime path is refused outright.
 * Past expiry the original Rule governs: the check reports a still-open TA as a failure rather than honouring it, and the PR gate refuses to rely on it.
 *
 * LIMITS (stated, not hidden). GitHub identifies the account, not the person behind it: if an agent can post as the operator's login, this check cannot tell. The mitigation the
 * repository can make is the digest (an approval is bound to exact text) plus unedited-comment and approver-login rules; a separate approver identity, or an Environment with
 * required reviewers on deploy, is the stronger control and is a repository setting, not code. The proof test is executed here (before and after expiry), but it is only
 * as honest as the code it exercises: review of the test is the control for that. Nothing blocks the GitHub Pages deploy job on this check yet, so a deviation in a deployed runtime
 * path is refused outright (invalid) until the deploy workflow is gated on it: a TA may be relied on for non-runtime paths only today.
 */
'use strict';
const crypto = require('crypto');

const LABEL = 'temporary-authorization';
// The heading text the issue form renders, in order: the parser and the form must agree (the contract test checks the form against this table).
const FIELDS = [
  ['ta_id', 'TA identifier'],
  ['rules', 'Charter Rule code(s)'],
  ['rule_text', 'Rule text affected (verbatim from the Charter)'],
  ['difference', 'Permitted difference and purpose'],
  ['paths', 'Permitted paths (one per line)'],
  ['behavior', 'Permitted behavior and release'],
  ['prohibited', 'What remains prohibited'],
  ['activation', 'Activation (UTC, ISO 8601)'],
  ['expiry', 'Expiry (UTC, ISO 8601, at most 7 days after activation)'],
  ['end_event', 'Earlier end event (optional)'],
  ['implementer', 'Accountable implementer'],
  ['prs', 'Linked PR(s)'],
  ['constraints', 'Test and customer-safety constraints'],
  ['mechanism', 'Sunset or restoration mechanism'],
  ['proof_test', 'Sunset proof test (automatic-sunset)'],
  ['restoration', 'Independent verifier and restoration steps (verified-restoration)'],
  ['evidence', 'Evidence links']
];
const OPTIONAL = new Set(['end_event', 'proof_test', 'restoration']);
const MECHANISMS = ['automatic-sunset', 'verified-restoration'];
const ID_RE = /^TA-\d{8}-\d{2}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?Z$/;
const MAX_MS = 7 * 24 * 3600 * 1000;
const RUNTIME = ['qr.html', 'modules/', 'api/', 'btnyc.json'];
const END_RE = /^OPERATOR ENDS TEMPORARY AUTHORIZATION (TA-\d{8}-\d{2})\s*$/;
const END_EVENTS = ['', 'none', 'issue-closed', 'operator-end'];
const LOGIN_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const EVIDENCE_URL_RE = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/(?:actions\/runs|commit|pull)\/\w+/;
const APPROVAL_RE = /^OPERATOR AUTHORIZES TEMPORARY AUTHORIZATION (TA-\d{8}-\d{2})\s*$/;

// A TA can never waive these (G-GOVERN-DEVIATION: not the Charter or its amendment power, not verification, evidence, rollback, safety, privacy, security). Conservative on purpose:
// an operator who wants one of these changed uses an Amendment (G-GOVERN-OVERRIDE), not a temporary permission.
const NON_WAIVABLE = [
  [/^G-GOVERN-/, 'governance rules (the Charter, its amendment power and the authorization process itself)'],
  [/^R-TEST-/, 'test integrity'], [/^R-INVARIANT-(REDTEST|PROVENANCE|BEHAVIORAL|PROVEN)/, 'verification evidence'],
  [/^R-SYSTEM-(GATEBYPASS|UNVERIFIABLE-CLAIM|CSP|OBSERVABILITY)/, 'gates, evidence and security'], [/^P-CONF-SAFETY$/, 'customer safety']
];
const WAIVER_WORDS = [
  [/\b(skip|disable|remove|weaken|silence|ignore|waive|bypass|mute)\w*\b[^.\n]{0,50}\b(test|tests|ci|gate|gates|suite|baseline|verification|check|checks)\b/i, 'weakens tests, gates or verification'],
  [/\b(hide|conceal|suppress|omit|falsif\w*|fake|misreport)\w*\b[^.\n]{0,50}\b(evidence|log|logs|result|results|failure|failures|price|prices|red)\b/i, 'conceals evidence or falsifies a price or result'],
  [/\b(bypass|disable|relax|waive|skip|remove|weaken)\w*\b[^.\n]{0,50}\b(privacy|security|safety|legal|consent|rollback|backup|restor\w*)\b/i, 'waives a safety, privacy, security, legal or rollback protection']
];
const PERMANENT = /\b(permanent(ly)?|from now on|going forward|all future|forever|amend(s|ed|ment)?\b|rewrit\w+|replace the rule|new standard)\b/i;
const PLACEHOLDER = /^(none|n\/a|na|tbd|todo|unknown|no response|_no response_|\?+|-+|\.+)\.?$/i;
const ASSENT = /^(yes|yep|ok|okay|sure|approved?|agreed?|go ahead|do it|just do it|fine|lgtm|proceed|authorized?|granted)\W*$/i;

const MIN = { ta_id: 1, activation: 1, expiry: 1, mechanism: 1, rules: 3, implementer: 3, prs: 2, paths: 3, evidence: 5 };
const norm = s => String(s || '').replace(/\s+/g, ' ').trim();
const lines = s => String(s || '').split('\n').map(x => x.trim()).filter(Boolean);
const real = (s, min = 15) => { const t = norm(s); return t.length >= min && !PLACEHOLDER.test(t) && !ASSENT.test(t); };

// ---- the form body ------------------------------------------------------------------------------------------------------------------------------------------
// GitHub renders a form field as "### <label>\n\n<value>" ("_No response_" when blank). Returns { key: text } for every heading it recognises.
function parseFields(body) {
  const out = {}, text = String(body || ''), heads = [...text.matchAll(/^###\s+(.+?)\s*$/gm)];
  heads.forEach((h, i) => {
    const key = (FIELDS.find(f => f[1] === h[1].trim()) || [])[0];
    if (!key) return;
    const end = i + 1 < heads.length ? heads[i + 1].index : text.length;
    const v = text.slice(h.index + h[0].length, end).trim();
    out[key] = /^_no response_$/i.test(v) ? '' : v;
  });
  return out;
}
const labelsOf = i => (i.labels || []).map(l => (typeof l === 'string' ? l : l.name));
// An Issue that presents itself as a TA, whatever its label: a missing label or a malformed form must never be a way around the check.
function looksLikeTA(issue) {
  // only an Issue that presents itself AS a TA (the form's heading, a "TA:" title or a TA id in the title); one that merely discusses the subject is ordinary work
  return !issue.pull_request && (/^\s*TA\s*[:\-]/i.test(issue.title || '') || /###\s+TA identifier/i.test(issue.body || '') || /\bTA-\d{8}-\d{2}\b/.test(issue.title || ''));
}

// ---- paths -------------------------------------------------------------------------------------------------------------------------------------------------
function globToRe(g) {
  const s = g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '.*');
  return new RegExp('^' + (g.endsWith('/') ? s + '.*' : s) + '$');
}
const pathMatches = (glob, file) => globToRe(glob).test(file);
function pathProblems(paths) {
  const p = [];
  if (!paths.length) p.push('no permitted path is named (a TA names an exact component, path or release)');
  if (paths.length > 12) p.push('more than 12 permitted paths: over-scoped');
  for (const g of paths) {
    if (/^(\*+|\*\*\/\*+|\.\/?|\/|\*\*\/)$/.test(g) || /^\*/.test(g)) p.push(`"${g}" matches (nearly) everything: over-scoped`);
    else if (/^\//.test(g) || /(^|\/)\.\.(\/|$)/.test(g)) p.push(`"${g}" is not a path inside the repository`);
    else if (/(^|\/)PROJECT_CHARTER\.html$/.test(g)) p.push('a TA cannot cover PROJECT_CHARTER.html (it cannot change the Charter)');
  }
  return p;
}
const touchesRuntime = paths => paths.some(g => RUNTIME.some(r => g === r || (r.endsWith('/') && g.startsWith(r))));
const cleanPaths = s => lines(s).map(x => x.replace(/^[-*]\s+/, '').replace(/^`|`$/g, ''));

// ---- the approval binds the exact material fields ----------------------------------------------------------------------------------------------------------
function digestOf(f) {
  const canon = {
    id: norm(f.ta_id), rules: parseRules(f.rules), rule_text: norm(f.rule_text), difference: norm(f.difference), paths: cleanPaths(f.paths).sort(), behavior: norm(f.behavior),
    prohibited: norm(f.prohibited), activation: norm(f.activation), expiry: norm(f.expiry), end_event: norm(f.end_event), mechanism: norm(f.mechanism), proof_test: norm(f.proof_test),
    restoration: norm(f.restoration), prs: parsePRs(f.prs),
    // what the operator approved also includes who is accountable, the limits that stay in force, and the evidence the approval rested on: editing any of them afterwards voids it
    implementer: norm(f.implementer), constraints: norm(f.constraints), evidence: norm(f.evidence)
  };
  return crypto.createHash('sha256').update(JSON.stringify(canon)).digest('hex').slice(0, 16);
}
const parseRules = s => [...new Set(String(s || '').split(/[\s,;]+/).map(x => x.trim()).filter(x => /^[RGP]-[A-Z0-9-]+$/.test(x)))].sort();
const parsePRs = s => [...new Set([...String(s || '').matchAll(/#(\d+)/g)].map(m => Number(m[1])))].sort((a, b) => a - b);
function approvalText(f) {
  return `OPERATOR AUTHORIZES TEMPORARY AUTHORIZATION ${norm(f.ta_id)}\nRule: ${parseRules(f.rules).join(', ')}\nActivation: ${norm(f.activation)}\nExpiry: ${norm(f.expiry)}\nDigest: ${digestOf(f)}`;
}
const editedAfter = c => !!(c.updated_at && c.created_at && Date.parse(c.updated_at) - Date.parse(c.created_at) > 60000);
// the verifier's GitHub login from the restoration field ("verifier: <login>"), or null
function verifierOf(f) { const m = /\bverifier\s*[:=]\s*@?([A-Za-z0-9-]+)/i.exec(norm(f.restoration)); return m && LOGIN_RE.test(m[1]) ? m[1] : null; }
// the operator's approval comment: first line fixed, then the four restated values. Returns { ok, why }.
function checkApproval(f, comments, approvers) {
  const mine = (comments || []).filter(c => approvers.includes((c.user || {}).login) && APPROVAL_RE.test(String(c.body || '').split('\n')[0]));
  if (!mine.length) return { ok: false, why: 'no operator approval comment: a generic "yes" is not an authorization; the operator pastes the text printed by `ta_check.js digest <issue>`' };
  const want = approvalText(f), reasons = [];
  for (const c of mine) {
    const body = String(c.body || '').replace(/\r/g, '').trim();
    if (editedAfter(c)) { reasons.push('the approval comment was edited after it was posted'); continue; }
    if (body !== want) { const dg = /Digest:\s*(\w+)/.exec(body); reasons.push(dg && dg[1] !== digestOf(f) ? 'the approval no longer matches the Issue: a field changed after approval (an edited date or path is not renewed or extended)' : 'the approval does not restate the TA id, Rule, activation, expiry and digest exactly'); continue; }
    return { ok: true, at: c.created_at, by: c.user.login };
  }
  return { ok: false, why: reasons[0] };
}

// ---- one TA record ----------------------------------------------------------------------------------------------------------------------------------------
// ctx: { charter: { codes:Set, text:string }, approvers:[login], tests:{ listed:[names], read(name)->text|null }, now:Date }
// Returns { id, number, state, problems, fields, approvedBy }. state: draft|pending|active|expired|withdrawn|invalid. Only state "active" with no problems may be relied on.
function evaluateTA(record, ctx) {
  const issue = record.issue, comments = record.comments || [], f = parseFields(issue.body), P = [], now = ctx.now.getTime();
  const open = issue.state === 'open', labelled = labelsOf(issue).includes(LABEL);
  if (!labelled) P.push(`the Issue is not labelled "${LABEL}" (a missing label grants no permission and does not hide the record)`);
  for (const [k, label] of FIELDS) if (!OPTIONAL.has(k) && !real(f[k], MIN[k] || 15)) P.push(`field missing or not a real answer: ${label}`);
  const id = norm(f.ta_id);
  if (id && !ID_RE.test(id)) P.push('the TA identifier must look like TA-YYYYMMDD-NN');
  // Rule
  const rules = parseRules(f.rules);
  if (!rules.length) P.push('no Charter Rule code is named');
  for (const r of rules) {
    if (!ctx.charter.codes.has(r)) P.push(`${r} is not a Rule code of the Charter`);
    const nw = NON_WAIVABLE.find(([re]) => re.test(r)); if (nw) P.push(`${r} cannot be waived by a TA (${nw[1]}); an Amendment under G-GOVERN-OVERRIDE is the only route`);
  }
  const quote = norm(f.rule_text).replace(/^["“>]+|["”]+$/g, '');
  if (quote && (quote.length < 20 || !ctx.charter.text.includes(quote))) P.push('the quoted Rule text is not found verbatim in the Charter (name the Rule and quote what it says)');
  // scope and content
  const paths = cleanPaths(f.paths);
  P.push(...pathProblems(paths));
  const work = norm(f.difference + ' ' + f.behavior);
  if (PERMANENT.test(work)) P.push('the permitted difference reads as a permanent or amending change; a TA is one-time and non-precedential (use G-GOVERN-OVERRIDE for an Amendment)');
  for (const [re, why] of WAIVER_WORDS) if (re.test(work)) P.push(`the permitted difference ${why}: not waivable by a TA`);
  // dates
  let act = NaN, exp = NaN;
  if (f.activation && !ISO_RE.test(norm(f.activation))) P.push('activation must be UTC ISO 8601 ending in Z'); else act = Date.parse(norm(f.activation));
  if (f.expiry && !ISO_RE.test(norm(f.expiry))) P.push('expiry must be UTC ISO 8601 ending in Z'); else exp = Date.parse(norm(f.expiry));
  if (!Number.isNaN(act) && !Number.isNaN(exp)) {
    if (exp <= act) P.push('expiry is not after activation');
    else if (exp - act > MAX_MS) P.push('expiry is more than seven calendar days after activation (the hard maximum)');
  }
  // sunset / restoration
  const mech = norm(f.mechanism);
  if (mech && !MECHANISMS.includes(mech)) P.push('the sunset mechanism must be automatic-sunset or verified-restoration');
  if (touchesRuntime(paths) && mech !== 'automatic-sunset') P.push('a deviation in a deployed runtime path (qr.html, modules/, api/, btnyc.json) needs automatic-sunset: a red check cannot withdraw it once deployed');
  if (mech === 'automatic-sunset') {
    const t = norm(f.proof_test);
    if (!t) P.push('automatic-sunset needs a proof test (a file listed in MASTER_TEST_SUITE.json)');
    else {
      const src = ctx.tests.listed.includes(t) ? ctx.tests.read(t) : null;
      if (src == null) P.push(`the sunset proof test ${t} is not a listed, existing test`);
      else if (!src.includes(id) || !src.includes(norm(f.expiry))) P.push(`the sunset proof test ${t} does not name this TA id and its expiry, so it proves nothing about this sunset`);
      else if (typeof ctx.tests.run !== 'function') P.push(`the sunset proof test ${t} cannot be executed here, so the sunset is unproven`);
      else if (!Number.isNaN(exp)) {
        // behavioural proof: the test is RUN at one second before and one second after expiry. A file that merely mentions the id and the date cannot print the right line for both moments.
        const at = ms => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z');
        for (const [when, word] of [[exp - 1000, 'in-force'], [exp + 1000, 'restored']]) {
          const r = ctx.tests.run(t, ['--ta', id, '--at', at(when)]) || {};
          if (r.status !== 0 || !new RegExp('^TA-SUNSET ' + word + ' ' + id + '$', 'm').test(String(r.stdout || ''))) { P.push(`the sunset proof test ${t} did not demonstrate "${word}" at ${at(when)} (it must exit 0 and print "TA-SUNSET ${word} ${id}" when run with --ta ${id} --at <time>)`); break; }
        }
      }
    }
  }
  if (mech === 'verified-restoration') {
    if (!real(f.restoration, 25) || !verifierOf(f)) P.push('verified-restoration needs an independent verifier (written "verifier: <github-login>") and the restoration steps');
    else if (norm(f.implementer) && new RegExp('(^|[^A-Za-z0-9-])' + verifierOf(f) + '($|[^A-Za-z0-9-])', 'i').test(norm(f.implementer))) P.push('the verifier must be independent of the implementer');
  }
  // an early end must be one this check can observe; a free-text condition would be a promise nobody evaluates
  if (!END_EVENTS.includes(norm(f.end_event).toLowerCase())) P.push('the early end event must be empty, "none", "issue-closed" or "operator-end": a free-text end condition cannot be checked, so it would be a promise nobody evaluates (an operator can always end a TA with an "OPERATOR ENDS TEMPORARY AUTHORIZATION <id>" comment)');
  // a deviation in deployed code cannot be relied on until the deploy job itself is gated on this check
  if (touchesRuntime(paths) && ctx.deployGated !== true) P.push('a deviation in a deployed runtime path cannot be relied on yet: the GitHub Pages deploy job is not gated on the temporary-authorization check, so nothing would stop or withdraw it');
  // approval (a request is not a grant)
  const ap = checkApproval(f, comments, ctx.approvers);
  if (!ap.ok) P.push(ap.why);
  else if (!Number.isNaN(act) && Date.parse(ap.at) > act) P.push('the approval was given after the stated activation: it cannot authorize a period that has begun');
  // the operator's end comment (observable, unedited, after the approval and before expiry) ends the TA early
  const ended = ap.ok && comments.some(c => ctx.approvers.includes((c.user || {}).login) && (END_RE.exec(String(c.body || '').split('\n')[0]) || [])[1] === id && !editedAfter(c) && Date.parse(c.created_at) >= Date.parse(ap.at) && Date.parse(c.created_at) <= now);
  const endedAt = ended ? Math.min(...comments.filter(c => ctx.approvers.includes((c.user || {}).login) && (END_RE.exec(String(c.body || '').split('\n')[0]) || [])[1] === id && !editedAfter(c) && Date.parse(c.created_at) >= Date.parse(ap.at)).map(c => Date.parse(c.created_at))) : NaN;
  // state
  let state;
  if (P.length === 1 && !ap.ok && !Number.isNaN(act) && now < act) state = 'draft';   // a well-formed request still waiting for the operator
  else if (P.length) state = 'invalid';
  else if (!open && now < exp) state = 'withdrawn';
  else if (ended && now < exp) state = 'withdrawn';
  else if (now < act) state = 'pending';
  else if (now < exp) state = 'active';
  else state = 'expired';
  if (state === 'expired' || (state === 'invalid' && !Number.isNaN(exp) && now >= exp)) {
    if (open) P.push('expired but the Issue is still open: the original Rule governs now; close it with the restoration evidence (a stale record is not an extension)');
    if (mech === 'verified-restoration') {
      // the named verifier (not any commenter), unedited, after the TA ended (expiry or the operator's earlier end), with a link to a run, commit or PR
      const who = (verifierOf(f) || '').toLowerCase(), from = Math.min(exp, Number.isNaN(endedAt) ? Infinity : endedAt);
      const ver = comments.find(c => /^RESTORATION VERIFIED\b/.test(String(c.body || '')) && EVIDENCE_URL_RE.test(String(c.body || '')) && who && String((c.user || {}).login || '').toLowerCase() === who && !editedAfter(c) && Date.parse(c.created_at) >= from);
      if (!ver) P.push(`expired without a "RESTORATION VERIFIED <link to a run, commit or PR>" comment from the named verifier (${verifierOf(f) || 'none named'}), unedited and posted after the TA ended`);
    }
    if (state === 'invalid') state = 'expired';
  }
  return { id, number: issue.number, state, problems: P, fields: f, approvedBy: ap.ok ? ap.by : null, window: [f.activation, f.expiry], open };
}

// ---- the release gate for one pull request ---------------------------------------------------------------------------------------------------------------
// pr: { number, body, files:[paths] }; load(n) -> a TA record { issue, comments } or null. Returns problems; [] means the PR may proceed.
function prGate(pr, load, ctx) {
  const body = String(pr.body || '').replace(/<!--[\s\S]*?-->/g, ' ');
  const cited = [...body.matchAll(/^\s*Temporary Authorization:\s*#(\d+)\s*$/gim)].map(m => Number(m[1]));
  const P = [];
  if (!cited.length) {
    // a concrete claim of a particular TA (its id, or "TA #n" / "Temporary Authorization #n") without the formal line. Prose ABOUT the mechanism is not a claim: a PR that implements or discusses TAs must not trip its own gate.
    if (/\bTA-\d{8}-\d{2}\b|\bTA\s*#\d+|\btemporary authori[sz]ation\s*#\d+/i.test(body)) P.push('the PR names a particular Temporary Authorization but has no "Temporary Authorization: #<issue>" line: an undisclosed or unreferenced exception is not authorized');
    if ((pr.files || []).some(x => /(^|\/)PROJECT_CHARTER\.html$/.test(x)) && /\b(temporary|exception|deviat\w+|waive\w*)\b/i.test(body)) P.push('a Charter change cannot ride on a temporary exception: only a separately approved Amendment (G-GOVERN-OVERRIDE) changes it');
    return P;
  }
  for (const n of cited) {
    const rec = load(n);
    if (!rec) { P.push(`Temporary Authorization #${n} does not exist`); continue; }
    const ev = evaluateTA(rec, ctx);
    for (const p of ev.problems) P.push(`TA #${n}: ${p}`);
    if (ev.state !== 'active') P.push(`TA #${n} is ${ev.state}, not active: the PR may not rely on it`);
    const paths = cleanPaths(ev.fields.paths);
    const prs = parsePRs(ev.fields.prs);
    if (!prs.includes(pr.number)) P.push(`TA #${n} does not list this PR (#${pr.number}) among its linked PRs: the exception does not follow the work to another PR`);
    for (const file of pr.files || []) {
      if (/(^|\/)PROJECT_CHARTER\.html$/.test(file)) P.push(`this PR changes PROJECT_CHARTER.html: a TA cannot change the Charter`);
      else if (!paths.some(g => pathMatches(g, file))) P.push(`${file} is outside the scope of TA #${n}`);
    }
  }
  return [...new Set(P)];
}

// ---- derived view ------------------------------------------------------------------------------------------------------------------------------------------
// evaluated: results of evaluateTA. Active and pending first, then expired within `days`.
function summarize(evaluated, now, days = 30) {
  const keep = evaluated.filter(e => ['active', 'pending', 'draft', 'invalid'].includes(e.state) || (e.state === 'expired' && now - Date.parse(e.fields.expiry || 0) <= days * 86400000) || e.state === 'withdrawn');
  const order = { active: 0, pending: 1, draft: 2, invalid: 3, expired: 4, withdrawn: 5 };
  return keep.sort((a, b) => order[a.state] - order[b.state] || a.number - b.number).map(e => ({ number: e.number, id: e.id, state: e.state, rules: parseRules(e.fields.rules), from: e.window[0], until: e.window[1], mechanism: e.fields.mechanism, problems: e.problems }));
}
// Whole-repository checks that need all the records: duplicate ids, and Issues that look like a TA without the label.
function checkAll(issues, evaluated) {
  const P = [], seen = new Map();
  for (const e of evaluated) { if (e.id) { if (seen.has(e.id)) P.push(`TA id ${e.id} is used by #${seen.get(e.id)} and #${e.number}: one id, one record`); else seen.set(e.id, e.number); } }
  for (const i of issues) if (i.state === 'open' && looksLikeTA(i) && !labelsOf(i).includes(LABEL)) P.push(`#${i.number} looks like a Temporary Authorization but is not labelled "${LABEL}": it grants nothing and is reported here`);
  return P;
}

// ---- charter text --------------------------------------------------------------------------------------------------------------------------------------------
function readCharter(html) {
  const codes = new Set([...html.matchAll(/id="((?:R|G|P)-[A-Z0-9-]+)"/g)].map(m => m[1]));
  const text = norm(html.replace(/<details[\s\S]*?<\/details>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;|&ldquo;|&rdquo;/g, '"').replace(/&#39;|&rsquo;|&lsquo;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
  return { codes, text };
}

// Reads and RUNS listed tests only (offline, with a timeout); the checker uses the exit status and output. Exported so the contract test can exercise the real runner.
function testRunner(root, listed) {
  const fs = require('fs'), path = require('path');
  return {
    read: n => { try { return fs.readFileSync(path.join(root, 'test_harness', n), 'utf8'); } catch (e) { return null; } },
    run: (n, args) => { if (!listed.includes(n)) return null; const r = require('child_process').spawnSync(process.execPath, [path.join(root, 'test_harness', n), ...args], { cwd: root, encoding: 'utf8', timeout: 60000 }); return { status: r.status, stdout: r.stdout }; }
  };
}

// ---- CLI -------------------------------------------------------------------------------------------------------------------------------------------------------
function main(argv) {
  const fs = require('fs'), path = require('path');
  const wq = require('./work_queue.js'), R = wq.repo(), ROOT = path.resolve(__dirname, '../..');
  const opt = n => { const i = argv.indexOf('--' + n); return i < 0 ? null : argv[i + 1]; };
  const charter = readCharter(fs.readFileSync(path.join(ROOT, 'PROJECT_CHARTER.html'), 'utf8'));
  const master = JSON.parse(fs.readFileSync(path.join(ROOT, 'test_harness/MASTER_TEST_SUITE.json'), 'utf8'));
  const approvers = (process.env.BTNYC_TA_APPROVERS ? process.env.BTNYC_TA_APPROVERS.split(',') : [wq.ghOne(`repos/${R}`).owner.login]).map(s => s.trim()).filter(Boolean);
  const wfText = (() => { try { return fs.readFileSync(path.join(ROOT, '.github/workflows/jekyll-gh-pages.yml'), 'utf8'); } catch (e) { return ''; } })();
  // the deploy job is gated only if the Pages workflow defines a job that runs this check and the deploy job needs it
  const deployGated = /^\s{2}temporary-authorization:\s*$/m.test(wfText) && /ta_check\.js/.test(wfText) && /needs:[^\n]*temporary-authorization/.test(wfText);
  const ctx = { charter, approvers, now: new Date(), deployGated, tests: Object.assign({ listed: master.test_files }, testRunner(ROOT, master.test_files)) };
  const load = n => { try { const issue = wq.ghOne(`repos/${R}/issues/${n}`); if (issue.pull_request) return null; return { issue, comments: wq.gh(`repos/${R}/issues/${n}/comments`) }; } catch (e) { return null; } };
  const cmd = argv[0] && !argv[0].startsWith('--') ? argv[0] : '';
  if (cmd === 'digest') {
    const rec = load(Number(argv[1])); if (!rec) { console.error('no such Issue'); return 2; }
    const f = parseFields(rec.issue.body); const own = evaluateTA({ issue: rec.issue, comments: [] }, ctx).problems.filter(p => !/approval/.test(p));
    own.forEach(p => console.log('problem (fix before approving): ' + p));
    console.log('\nPaste this as ONE comment on the Issue, only if you authorize exactly what the Issue says (an edit afterwards invalidates it):\n\n' + approvalText(f));
    return own.length ? 1 : 0;
  }
  const all = wq.gh(`repos/${R}/issues?state=all&labels=${LABEL}`).filter(i => !i.pull_request);
  const openAll = wq.gh(`repos/${R}/issues?state=open`);
  const records = all.map(i => ({ issue: i, comments: wq.gh(`repos/${R}/issues/${i.number}/comments`) }));
  const evaluated = records.map(r => evaluateTA(r, ctx));
  if (cmd === 'list') {
    const rows = summarize(evaluated, ctx.now.getTime(), Number(opt('days') || 30));
    if (argv.includes('--json')) console.log(JSON.stringify(rows, null, 1));
    else if (!rows.length) console.log('No Temporary Authorization is active, pending or recently expired.');
    else rows.forEach(r => console.log(`#${r.number}  ${r.id || '(no id)'}  ${r.state.toUpperCase()}  ${r.rules.join(',')}  ${r.from} .. ${r.until}  ${r.mechanism || ''}${r.problems.length ? '\n    ' + r.problems.join('\n    ') : ''}`));
    return 0;
  }
  if (argv.includes('--pr')) {
    const n = Number(opt('pr')), pr = wq.ghOne(`repos/${R}/pulls/${n}`), files = wq.gh(`repos/${R}/pulls/${n}/files`).map(x => x.filename);
    const probs = prGate({ number: n, body: pr.body, files }, load, ctx);
    probs.forEach(p => console.log(p));
    console.log(probs.length ? `${probs.length} problem(s): PR #${n} may not rely on a Temporary Authorization` : `ok: PR #${n} relies on no exception, or on a valid, approved, in-scope, active one`);
    return probs.length ? 1 : 0;
  }
  // the standing check: every open record valid; recently expired records closed with their evidence; nothing unlabelled
  let bad = 0;
  for (const e of evaluated) {
    const recent = e.state === 'expired' && ctx.now.getTime() - Date.parse(e.fields.expiry || 0) <= 30 * 86400000;
    if (e.state !== 'draft' && e.problems.length && (e.open || recent)) { bad++; e.problems.forEach(p => console.log(`#${e.number} ${e.id || ''}: ${p}`)); }
  }
  checkAll(openAll, evaluated).forEach(p => { bad++; console.log(p); });
  const act = evaluated.filter(e => e.state === 'active' && !e.problems.length);
  console.log(bad ? `${bad} problem(s)` : `ok: ${evaluated.length} Temporary Authorization record(s), ${act.length} active${act.length ? ' (' + act.map(e => e.id).join(', ') + ')' : ''}, none invalid, expired or unlabelled`);
  return bad ? 1 : 0;
}

module.exports = { testRunner, verifierOf, END_EVENTS, FIELDS, LABEL, MECHANISMS, NON_WAIVABLE, parseFields, parseRules, looksLikeTA, pathMatches, pathProblems, digestOf, approvalText, checkApproval, evaluateTA, prGate, summarize, checkAll, readCharter, touchesRuntime };
if (require.main === module) process.exit(main(process.argv.slice(2)));
