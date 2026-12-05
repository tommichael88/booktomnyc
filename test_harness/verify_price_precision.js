#!/usr/bin/env node
/**
 * verify_price_precision.js -- R-PRICE-PRECISION: pricing may not claim more precision than the resolution permits (T180 6/n). Closed for the 26 pinned points by the operator's ruling on Issue 101 (LEGACY-LEDGER-234).
 *
 * The Charter (Part VIII): "the presented outcome must not claim a level of precision the active resolution state does not justify. Exact quote, bounded range, conditional quote, and diagnostic pricing are
 * distinct reproducible outcomes." "Numeric precision bands belong to the owning policy/specification; this Playbook does not invent universal gap values." Accomplishment: "For every quote, the presented
 * exact amount, range, condition, or diagnostic is no more precise than the active resolved evidence supports; an unsupported exact amount is rejected."
 *
 * WHAT IS MEASURED. The production panel path (buildQuotePanelModel -> computeQuoteFromState, the three engine modules whole) for every service at quantities 1 and 3, with NO customer evidence (no answers, no
 * tags): the least resolved state a quote can be asked for. For each point: the checkout state, whether the legacy confidence bar is met (meetsConfidenceBar, the engine's existing measure of "enough evidence"),
 * and the FORM of the presented price: an exact "$X", or a lower bound "From $X".
 *
 * WHAT IS FOUND (T180, pinned below; the numbers are the evidence in #234), AND WHAT T182 CHANGED. At T180 the presentation had two forms, exact and "From $", chosen by the checkout state alone, so the exact form was
 *   presented below the confidence bar at 132 of 152 no-evidence points. The Operator's direction (2026-10-16 23:34 NY, confirmed 2026-10-17 02:30 NY) is that a flat quote is a FLOOR that rises with the time the
 *   client's answers add: it reads "From $X" until the engine's own confidence bar is met and a plain "$X" once the client has answered what sets the time (resolvePriceStatement, one definition for the panel and the
 *   card). That is now built for every quote the time model prices (q.timePriced: flat-rate services), which is 106 of the 132 points: the form follows the evidence for them. What remains is pinned: 26 of 152 points
 *   are services the time model does not price (hourly and assembly estimates drawn on the flat-rate card), and they still present an exact amount below the bar. The Rule's other two outcomes, a bounded range
 *   and a conditional quote, still do not exist, and the catalog still authors no precision policy (no bands, no thresholds, no ranges), so the Rule's mechanical test has no boundary to be written at.
 *   The 26 were an Operator decision (#234, carried to Issue 101). RULED (Issue 101; the operator's words are relayed in the Issue 30 handoff comment): "From $X" is the real lowest applicable ticket/call-out price, and the 26
 *   are cleared by customer behaviour, not by assertion. IMPLEMENTED: resolvePriceStatement states "From $X" for a catalog service below the confidence bar, and the curated card states it through the same function
 *   (resolveCardPriceStatement). Nothing is repriced: the amount is the one the engine already quoted, and section 2b measures that it IS the lowest the service can quote at every answer the customer can give.
 *   Still true and still pinned: the Rule's other two outcomes (a bounded range, a conditional quote) do not exist, and the catalog authors no precision policy (the KNOWN GAP below).
 *
 * WHAT CHANGED IN THIS TEST (Issue 101). The KNOWN-VIOLATION pin (`exactBelowBar: 26`) is gone; the line "no exact amount is presented below the confidence bar", already written as the Rule states it, replaces it. The
 * sweep now seeds `_svc` the way the production session does for every catalog tap (S._svc = svc, prefillSmartQuoteFromService); without it the panel was never handed the service and the sweep could not see the statement a
 * customer reads. The planted original (the rule line removed from the engine) is run through the same detector and must find the 26 again.
 *
 * NON-VACUITY (R-TEST-CANFAIL): the detector is run on synthetic points (an exact amount at an unmet bar is a violation; a "From $" is not; an exact amount at a met bar is not) and counts exactly those; the sweep
 * contains points in each state and in both bar statuses, so the detector was not handed a one-sided catalog.
 *
 * Deliberately NOT tagged @enforces: the catalog still authors no precision policy, so the Rule has no mechanical boundary to enforce; this test measures the sweep and the lowest-price invariant, which is less than the whole Rule (the Charter rule-index test counts @enforces tags).
 * Node only; no browser, no network.
 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = process.env.BTNYC_ROOT ? path.resolve(process.env.BTNYC_ROOT) : path.resolve(__dirname, '..');
let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) { passed++; console.log('  ✓ ' + label); } else { failed++; console.log('  ✗ ' + label + (detail ? ' -- ' + detail : '')); } };

const DB = JSON.parse(fs.readFileSync(path.join(ROOT, 'btnyc.json'), 'utf8'));
const sb = { DB, SERVICE_DATA: DB, window: { DB }, console: { log() {}, warn() {}, error() {} } }; sb.global = sb; vm.createContext(sb);
for (const f of ['pricing_engine.js', 'nlp_engine.js', 'orchestrator_engine.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sb, { filename: f });
sb.initNlpSets(); if (typeof sb.refreshNlpPreviewBindings === 'function') sb.refreshNlpPreviewBindings();   // booted as the page boots it (verify_harness_boots_nlp.js): section 2c types free text

const QTYS = [1, 3];
const formOf = d => /^From \$\d/.test(d) ? 'from' : /^\$\d/.test(d) ? 'exact' : 'other';
// the detector: an exact amount presented while the engine's own confidence measure says the evidence is below the bar
const unsupported = rows => rows.filter(r => r.form === 'exact' && !r.bar);

console.log('verify_price_precision.js');
console.log('\n1. The outcomes the Rule names, and the policy it says they come from');
const policyKeys = new Set(); (function walk(o) { if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { policyKeys.add(k); walk(v); } })([DB.global_rules, DB.invariants, DB.meta, DB.workflow, DB.checkout_states]);
const precisionKeys = [...policyKeys].filter(k => /(^|_)(precision|bands?|price_range|estimate_range|bounded|conditional_quote)(_|$)/i.test(k));
check('KNOWN GAP (pinned, #234): the catalog authors no precision policy -- no key naming a precision band, a price range, a bounded or a conditional quote (found: ' + (precisionKeys.join(', ') || 'none') + ')', precisionKeys.length === 0, precisionKeys.join(', '));

console.log('\n2. The production panel path, every service, quantities ' + QTYS.join(', ') + ', no customer evidence');
const rows = []; let errors = 0, forks = 0;
for (const s of DB.services) for (const q of QTYS) {
  const st = { qty: q, _svc: s, intent: { key: s.id, category: s.ui_taxonomy.category_id, label: 'x', qtyLabel: 'item' }, stype: 'Repair', answers: {}, detTagIds: [], manTagIds: [], negatedTagIds: [], inherentTagIds: [] };   // _svc: production seeds it for every catalog tap
  try {
    const m = sb.buildQuotePanelModel(st, DB);
    if (m.mode !== 'quote') { forks++; continue; }
    rows.push({ id: s.id, q, state: m.q.checkoutStateKey, bar: !!m.q.meetsConfidenceBar, timePriced: !!m.q.timePriced, form: formOf(m.q.priceDisplay), shown: m.q.priceDisplay });
  } catch (e) { errors++; }
}
check('the sweep ran through the production panel path for all ' + DB.services.length + ' services x ' + QTYS.length + ' quantities with no error and no fork panel', rows.length === DB.services.length * QTYS.length && errors === 0 && forks === 0, 'rows ' + rows.length + ', errors ' + errors + ', forks ' + forks);
check('every presented price is one of the two forms (no range, no condition anywhere in the sweep)', rows.every(r => r.form === 'exact' || r.form === 'from'), [...new Set(rows.filter(r => r.form === 'other').map(r => r.shown))].join(', '));
const tally = {}; for (const r of rows) { const k = r.state + ' | bar ' + (r.bar ? 'met' : 'unmet') + ' | ' + r.form; tally[k] = (tally[k] || 0) + 1; }
console.log('     (' + Object.entries(tally).sort().map(([k, v]) => k + ': ' + v).join('; ') + ')');

// T182: the form follows the evidence for every quote the time model prices; for the rest it is still a function of the checkout state alone
const timed = rows.filter(r => r.timePriced && (r.state === 'standard_flat_rate'));
check('diagnostic and project_based present "From $" at every point (' + rows.filter(r => r.state === 'diagnostic' || r.state === 'project_based').length + ' points), whatever the confidence', rows.filter(r => r.state === 'diagnostic' || r.state === 'project_based').every(r => r.form === 'from') && rows.some(r => r.state === 'diagnostic') && rows.some(r => r.state === 'project_based'));
check('a flat quote the time model prices presents "From $" below the confidence bar (' + timed.filter(r => !r.bar).length + ' points) and the exact amount once the bar is met (' + timed.filter(r => r.bar).length + ' points): the form follows the evidence (#234, T182)',
  timed.filter(r => !r.bar).length > 0 && timed.filter(r => r.bar).length > 0 && timed.filter(r => !r.bar).every(r => r.form === 'from') && timed.filter(r => r.bar).every(r => r.form === 'exact'), JSON.stringify(timed.filter(r => (r.form === 'from') === r.bar).slice(0, 3)));
check('every flat-rate service the time model prices is in that group (a time-priced quote is never presented as an exact amount below the bar)', unsupported(rows.filter(r => r.timePriced)).length === 0);

const FORMERLY_PINNED = 26;   // T180/T182: points that presented an exact amount below the bar before the Issue 101 ruling; kept only to prove the detector still sees them when the rule is removed
const bad = unsupported(rows);
check('R-PRICE-PRECISION (Issue 101): no exact amount is presented below the confidence bar (measured: ' + bad.length + ' of ' + rows.length + ' no-evidence points)', bad.length === 0, bad.map(r => r.id + ' x' + r.q + ' ' + r.shown).join(', '));
const nowFrom = rows.filter(r => r.state === 'standard_flat_rate' && !r.bar && !r.timePriced);
check('the ' + FORMERLY_PINNED + ' points the time model does not price now read "From $X" (' + nowFrom.length + ' of ' + rows.length + ')', nowFrom.length === FORMERLY_PINNED && nowFrom.every(r => r.form === 'from'), nowFrom.length + ' points');
const svcs = [...new Set(nowFrom.map(r => r.id))];
console.log('     (services affected at either quantity: ' + svcs.length + ' of ' + DB.services.length + ': ' + svcs.join(', ') + ')');

console.log('\n2b. "From $X" is the real lowest price: at EVERY answer the customer can give to those services, the amount shown is no more than any price they can still reach');
{
  const mods = s => { const out = []; for (const st of s.intake_chain || []) { const k = st.module || st; const m = DB.intake_modules[k]; if (!m || !m.client_response) continue; out.push([k, ((st.params && st.params.client_response) || m.client_response).map(o => o.label || o)]); } return out; };
  const CAP = 6000;   // largest answer space enumerated; a catalog change past it must raise the cap on purpose, so the invariant is never silently skipped
  let enumerated = 0, states = 0, above = [], tooBig = [], exactUnmet = [];
  for (const id of svcs) {
    const s = DB.services.find(x => x.id === id), ms = mods(s);
    let size = 1; for (const [, l] of ms) size *= l.length + 1;
    if (size > CAP) { tooBig.push(id + ' ' + size); continue; }
    for (const q of QTYS) {
      let parts = [{}]; for (const [k, labels] of ms) { const nx = []; for (const c of parts) { nx.push(c); for (const l of labels) nx.push(Object.assign({}, c, { [k]: l })); } parts = nx; }
      const priced = parts.map(a => { const m = sb.buildQuotePanelModel({ qty: q, _svc: s, intent: { key: id, category: s.ui_taxonomy.category_id, label: 'x', qtyLabel: 'item' }, stype: 'Repair', answers: a, detTagIds: [], manTagIds: [], negatedTagIds: [], inherentTagIds: [] }, DB).q; return { a, p: m.laborCalc, bar: !!m.meetsConfidenceBar, shown: m.priceDisplay }; });
      states += priced.length;
      for (const r of priced) {
        if (!r.bar && !/^From \$\d/.test(r.shown)) exactUnmet.push(id + ' ' + JSON.stringify(r.a));
        const lowest = Math.min(...priced.filter(y => Object.keys(r.a).every(k => y.a[k] === r.a[k])).map(y => y.p));
        if (!r.bar && r.p > lowest) above.push(id + ' x' + q + ' ' + JSON.stringify(r.a) + ' shows ' + r.p + ' but ' + lowest + ' is reachable');
      }
    }
    enumerated++;
  }
  check('every answer space was enumerated, none skipped (' + enumerated + ' services, ' + states + ' states at quantities ' + QTYS.join(', ') + '; cap ' + CAP + ' per service)', enumerated === svcs.length && !tooBig.length, tooBig.join(', '));
  check('at no answer does one of these services state an exact amount below the bar', exactUnmet.length === 0, exactUnmet.slice(0, 3).join(' | '));
  check('at no answer does "From $X" exceed a price the customer can still reach by answering the rest (the amount IS the lowest applicable price)', above.length === 0, above.slice(0, 3).join(' | '));
}

console.log('\n2c. The curated card states the same price the panel does (resolveCardPriceStatement is the card\'s only statement), typed as a customer types a service name');
{
  let cardRows = 0, cardBad = [], cardFrom = 0;
  for (const s of DB.services) {
    const name = (s.ui_taxonomy && s.ui_taxonomy.display_name) || s.id;
    let r; try { r = sb.executeWorkflow(sb.collectBookingContext_freeText(name), DB); } catch (e) { continue; }
    if (!r || !r.quote || r.entityType !== 'service' || r.quote.meetsConfidenceBar !== false || r.quote.timePriced) continue;
    cardRows++;
    const st = sb.resolveCardPriceStatement(r);
    if (st && /^From \$\d/.test(st.display)) cardFrom++; else cardBad.push(name + ' -> ' + (r.entity && r.entity.id) + ' ' + (st ? st.display : '$' + r.quote.laborEstimate));
  }
  check('typed service names that reach a catalog service below the bar and not time-priced: the card reads "From $X" for all of them (' + cardFrom + ' of ' + cardRows + ')', cardRows > 0 && cardBad.length === 0, cardBad.slice(0, 3).join(' | '));
  check('a service at the bar, or a quote with no service, keeps the plain card price (resolveCardPriceStatement is null there)', sb.resolveCardPriceStatement({ entityType: 'dynamic', entity: null, quote: { laborEstimate: 90, meetsConfidenceBar: false } }) === null && sb.resolveCardPriceStatement({ entityType: 'service', entity: { id: 'x' }, quote: { laborEstimate: 90, meetsConfidenceBar: true } }) === null);
}

console.log('\n2d. Is the opening "From $X" a price a customer can finish at? (independent QA on PR 118: the unanswered state is not itself a completed answer)');
{
  // For each affected service and quantity: the opening price (no answers) against the lowest price over FULLY answered states (every intake module answered). A floor no completed answer reaches is a
  // lower bound, not the "real lowest applicable price" the ruling on Issue 101 names; nothing here repairs that, it is measured and pinned so it can neither grow nor be fixed unnoticed.
  const mods2 = s => { const out = []; for (const st of s.intake_chain || []) { const k = st.module || st; const m = DB.intake_modules[k]; if (!m || !m.client_response) continue; out.push([k, ((st.params && st.params.client_response) || m.client_response).map(o => o.label || o)]); } return out; };
  const KNOWN_FLOOR_BELOW_COMPLETED = ['furniture_repair_hourly', 'pax_wardrobe_assembly', 'washer_repair'];   // measured 2026-12-05: opening price < every fully answered price (Issue 101 follow-up decision)
  const panel = (S, s, q, a) => S.buildQuotePanelModel({ qty: q, _svc: s, intent: { key: s.id, category: s.ui_taxonomy.category_id, label: 'x', qtyLabel: 'item' }, stype: 'Repair', answers: a, detTagIds: [], manTagIds: [], negatedTagIds: [], inherentTagIds: [] }, DB).q;
  const measure = (S, openingShift) => {
    const out = [];
    for (const id of svcs) {
      const s = DB.services.find(x => x.id === id), ms = mods2(s);
      for (const q of QTYS) {
        let parts = [{}]; for (const [k, labels] of ms) { const nx = []; for (const c of parts) for (const l of labels) nx.push(Object.assign({}, c, { [k]: l })); parts = nx; }
        const completed = ms.length ? Math.min(...parts.map(a => panel(S, s, q, a).laborCalc)) : panel(S, s, q, {}).laborCalc;
        out.push({ id, q, opening: panel(S, s, q, {}).laborCalc + (openingShift || 0), completed, hideMaterials: !!panel(S, s, q, {}).hideMaterials });
      }
    }
    return out;
  };
  const flag = ms => [...new Set(ms.filter(r => r.opening < r.completed).map(r => r.id))].sort();
  const m0 = measure(sb, 0);
  check('every one of the ' + svcs.length + ' services was measured at both quantities (' + m0.length + ' points)', m0.length === svcs.length * QTYS.length);
  check('the opening price is reachable by a completed answer for ' + (svcs.length - flag(m0).length) + ' of ' + svcs.length + ' services (opening = lowest completed price)', m0.filter(r => !KNOWN_FLOOR_BELOW_COMPLETED.includes(r.id)).every(r => r.opening === r.completed), m0.filter(r => !KNOWN_FLOOR_BELOW_COMPLETED.includes(r.id) && r.opening !== r.completed).map(r => r.id + ' x' + r.q + ' ' + r.opening + ' vs ' + r.completed).join(', '));
  check('KNOWN GAP (pinned, Issue 101 follow-up): exactly ' + KNOWN_FLOOR_BELOW_COMPLETED.length + ' services open below every completed answer (' + flag(m0).join(', ') + '); a fourth, or one repaired, fails here', JSON.stringify(flag(m0)) === JSON.stringify(KNOWN_FLOOR_BELOW_COMPLETED), JSON.stringify(flag(m0)));
  console.log('     (' + m0.filter(r => KNOWN_FLOOR_BELOW_COMPLETED.includes(r.id)).map(r => r.id + ' x' + r.q + ': opens ' + r.opening + ', lowest completed ' + r.completed).join('; ') + ')');
  const fake = measure(sb, -1);
  check('planted fake floor (every opening price lowered by $1, a price no customer can finish at): the strengthened check flags all ' + svcs.length + ' services, so it can fail', flag(fake).length === svcs.length, flag(fake).length + ' flagged');
  check('no service in this group states "Fixed price" under a below-bar "From $X" (the subline never contradicts the statement; measured at both quantities)', m0.every(r => !r.hideMaterials));
}

console.log('\n3. Non-vacuity: the detector counts exactly the violations it is given');
{
  const syn = [
    { id: 'a', form: 'exact', bar: false },     // violation
    { id: 'b', form: 'from', bar: false },       // a lower bound at an unmet bar is the honest form
    { id: 'c', form: 'exact', bar: true },       // an exact amount with the evidence to support it
    { id: 'd', form: 'exact', bar: false },     // violation
    { id: 'e', form: 'from', bar: true },
  ];
  const got = unsupported(syn).map(r => r.id).join('');
  check('on five synthetic points the detector finds exactly the two exact amounts at an unmet bar (a, d)', got === 'ad', got);
  check('on the sweep with every unmet-bar exact amount turned into a lower bound it finds none (the form the test takes when #234 is implemented)', unsupported(rows.map(r => r.form === 'exact' && !r.bar ? { ...r, form: 'from' } : r)).length === 0);
  check('and the sweep it was run on holds both bar statuses and both forms (the detector was not handed a one-sided catalog)', rows.some(r => r.bar) && rows.some(r => !r.bar) && rows.some(r => r.form === 'exact') && rows.some(r => r.form === 'from'));
  // the planted original: the engine without the Issue 101 rule line, run through the same sweep and the same detector, must show the violations again (the test fails without the fix)
  {
    const src = fs.readFileSync(path.join(ROOT, 'pricing_engine.js'), 'utf8');
    const ruleLine = src.split('\n').find(l => /if \(svc && q\.meetsConfidenceBar === false\) return \{ display: 'From '/.test(l));
    check('the rule is one line in the engine, so it can be planted out', !!ruleLine);
    const sb2 = { DB, SERVICE_DATA: DB, window: { DB }, console: { log() {}, warn() {}, error() {} } }; sb2.global = sb2; vm.createContext(sb2);
    vm.runInContext(src.replace(ruleLine, ''), sb2, { filename: 'pricing_engine.js(planted)' });
    for (const f of ['nlp_engine.js', 'orchestrator_engine.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sb2, { filename: f });
    const planted = [];
    for (const s of DB.services) for (const q of QTYS) {
      const m = sb2.buildQuotePanelModel({ qty: q, _svc: s, intent: { key: s.id, category: s.ui_taxonomy.category_id, label: 'x', qtyLabel: 'item' }, stype: 'Repair', answers: {}, detTagIds: [], manTagIds: [], negatedTagIds: [], inherentTagIds: [] }, DB);
      if (m.mode === 'quote') planted.push({ id: s.id, form: formOf(m.q.priceDisplay), bar: !!m.q.meetsConfidenceBar });
    }
    check('planted original (rule removed): the detector finds the ' + FORMERLY_PINNED + ' exact amounts below the bar again (found ' + unsupported(planted).length + ')', unsupported(planted).length === FORMERLY_PINNED);
  }
}

console.log('\n[Price precision: the time model closes 106 of the 132 (#234); the ruling on Issue 101 closes the other 26] ' + passed + ' passed, ' + failed + ' failed (of ' + (passed + failed) + ' checks)');
process.exit(failed ? 1 : 0);
