#!/usr/bin/env node
/**
 * verify_hook_routes.js -- Issue 99 (operator ruling): a wall or cabinet hook install, and reattaching or repairing a hook, is the existing mounting job; a fishing hook is kept out of mounting and gets no quote (no price, no bookable work; the page shows its legacy browse flow, with no not-offered notice).
 *
 * Before: "hook" named no object. "put a hook under the sink" went to Angle Stop Replacement ($60), "install a cabinet hook" to Cabinet Door Adjustment ($35), and "hang a hook on the wall" /
 *         "fix a hook that fell off" to the generic dynamic fallback ($159 / $183); "fish hook" also got the $183 fallback.
 * After:  a `wall hook` object routes every wall/cabinet hook phrase to the Generic Mounting Service at that service's own price (no hook-specific price was chosen by the ruling: this is INTERIM reuse of the already offered service at its existing price, not an operator-approved hook fee; Issue 99 still asks for that decision); a `fish hook` object
 *         (no service) keeps fishing hooks out of mounting: they get the fallback route with no quote and no price (not an explicit "not offered" message; none exists for this object).
 * Counterexamples (planted): without the `wall hook` object the install phrases do not reach mounting; without the `fish hook` object "fish hooks" is a mounting job.
 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = process.env.QR_ROOT || path.resolve(__dirname, '..');
const { check: _check, finish } = require('./_shared.js'); const check = (l, c) => _check(l, c);
const { engine } = require('./_engine.js');
function load(mod) {
    const DB = JSON.parse(fs.readFileSync(path.join(ROOT, 'btnyc.json'), 'utf8')); if (mod) mod(DB);
    const sb = { DB, SERVICE_DATA: DB, window: { DB }, console: { log() {}, warn() {}, error() {}, info() {}, debug() {} } }; sb.global = sb; vm.createContext(sb);
    vm.runInContext(engine().wrapper, sb); if (typeof sb.initNlpSets === 'function') sb.initNlpSets(); return sb;
}
const run = (sb, t) => sb.executeWorkflow(sb.collectBookingContext_freeText(t), sb.DB);
const ent = (sb, t) => { const r = run(sb, t); return r.entity && r.entity.id || null; };
const MOUNT = 'generic_mounting_service';
const E = load();
const price = E.DB.services.find(s => s.id === MOUNT);
check('the mounting service exists and is priced (the ruling chose no price)', !!price && (price.base_price > 0 || run(E, 'hang a coat hook').quote.laborEstimate > 0));
const INSTALL_REPAIR = ['put a hook under the sink', 'hang a hook on the wall', 'fix a hook that fell off', 'install a cabinet hook', 'reattach the towel hook', 'hang a coat hook',
    'I need a hook installed', 'put up a towel hook', 'attach a robe hook to the wall', 'repair a wall hook'];
for (const t of INSTALL_REPAIR) check(`"${t}" is the mounting job`, ent(E, t) === MOUNT, ent(E, t));
const quoted = run(E, 'hang a hook on the wall').quote.laborEstimate;
check('a hook is priced as the mounting service is, with no hook-specific price', INSTALL_REPAIR.every(t => run(E, t).quote.laborEstimate === quoted), quoted);
for (const t of ['fish hook', 'fishing hook', 'fish hooks', 'remove a fish hook from my finger', 'I need a fishing hook removed']) {
    // Independent QA on PR 117: "not offered" over-claimed. What the engine returns is a fallback route with NO entity, NO quote (so no price and no bookable work) and the legacy browse flow; it carries no
    // not-offered notice (unsupportedTrade is null), so the customer is not told "we don't do this", they are simply not quoted. Asserted as exactly that.
    const r = run(E, t); check(`"${t}" gets no service, no quote and no price, and is not mounting (fallback route, legacy browse flow, no notice)`, !r.entity && r.entityType === 'fallback' && r.quote == null && r.uiTemplate === 'legacy_flow' && r.unsupportedTrade == null, JSON.stringify({ e: r.entity && r.entity.id, t: r.entityType, q: r.quote, u: r.uiTemplate, n: r.unsupportedTrade }));
}
// "hook up" is a different job (connecting an appliance), and the full suite caught the first draft of this object sending "hook up a new outlet" to mounting: the object names a hook as a THING only.
const KEEP = { 'put a shelf under the sink': 'shelf_mounting_standard_buy_the_hour', 'hook up my dishwasher': 'dishwasher_repair', 'hook up the washing machine': 'washer_repair', 'hook up a tv': 'flatscreen_mounting_standard',
    'hook up a fridge water line': 'refrigerator_water_line_install' };
for (const t in KEEP) check(`"${t}" keeps its route (${KEEP[t]})`, ent(E, t) === KEEP[t], ent(E, t));
const noHook = load(DB => { DB.intent_mappings.objects = DB.intent_mappings.objects.filter(o => o.keyword !== 'wall hook' && o.keyword !== 'fish hook'); });
check('planted original (no wall hook object): "hang a hook on the wall" is NOT the mounting job (this is the defect)', ent(noHook, 'hang a hook on the wall') !== MOUNT, ent(noHook, 'hang a hook on the wall'));
check('planted original: "install a cabinet hook" is NOT the mounting job', ent(noHook, 'install a cabinet hook') !== MOUNT, ent(noHook, 'install a cabinet hook'));
const noGuard = load(DB => { DB.intent_mappings.objects = DB.intent_mappings.objects.filter(o => o.keyword !== 'fish hook'); });
check('planted: without the fish-hook guard "fish hooks" (the plural names a hook) routes to mounting (why the guard exists)', ent(noGuard, 'fish hooks') === MOUNT, ent(noGuard, 'fish hooks'));
check('planted: without the guard "I need new fishing hooks" routes to mounting too', ent(noGuard, 'I need new fishing hooks') === MOUNT, ent(noGuard, 'I need new fishing hooks'));
check('planted: without the guard "fish hooks" carries a price, so the no-quote assertion above can fail (a priced fishing hook is the defect it catches)', !!run(noGuard, 'fish hooks').quote && run(noGuard, 'fish hooks').quote.laborEstimate > 0);
for (const t of ['hook up a new outlet', 'hook up the stove']) check(`"${t}" is not the mounting job`, ent(E, t) !== MOUNT, ent(E, t));
const bare = load(DB => { DB.intent_mappings.objects.find(o => o.keyword === 'wall hook').synonyms.push('hook'); DB.intent_mappings.objects.find(o => o.keyword === 'wall hook').full_weight_synonyms.push('hook'); });
check('planted: a bare "hook" phrase would send "hook up a new outlet" to mounting (why every phrase names a hook as a thing)', ent(bare, 'hook up a new outlet') === MOUNT, ent(bare, 'hook up a new outlet'));
finish();
