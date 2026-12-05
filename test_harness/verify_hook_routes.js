#!/usr/bin/env node
/**
 * verify_hook_routes.js -- Issue 99 (operator ruling): a wall or cabinet hook install, and reattaching or repairing a hook, is the existing mounting job; a fishing hook is not offered.
 *
 * Before: "hook" named no object. "put a hook under the sink" went to Angle Stop Replacement ($60), "install a cabinet hook" to Cabinet Door Adjustment ($35), and "hang a hook on the wall" /
 *         "fix a hook that fell off" to the generic dynamic fallback ($159 / $183); "fish hook" also got the $183 fallback.
 * After:  a `hook` object routes every wall/cabinet hook phrase to the Generic Mounting Service at that service's own price (no price was chosen by the ruling); a `fish hook` object
 *         (no service) keeps fishing hooks out of mounting, so the customer sees the not-offered fallback.
 * Counterexamples (planted): without the `hook` object the install phrases do not reach mounting; without the `fish hook` object "fish hook" is mounting.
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
    const r = run(E, t); check(`"${t}" is not offered (no service, not mounting)`, !r.entity && r.entityType === 'fallback', r.entity && r.entity.id || r.entityType);
}
const KEEP = { 'put a shelf under the sink': 'shelf_mounting_standard_buy_the_hour' };
for (const t in KEEP) check(`"${t}" keeps its route (${KEEP[t]})`, ent(E, t) === KEEP[t], ent(E, t));
const noHook = load(DB => { DB.intent_mappings.objects = DB.intent_mappings.objects.filter(o => o.keyword !== 'hook' && o.keyword !== 'fish hook'); });
check('planted original (no hook object): "hang a hook on the wall" is NOT the mounting job (this is the defect)', ent(noHook, 'hang a hook on the wall') !== MOUNT, ent(noHook, 'hang a hook on the wall'));
check('planted original: "install a cabinet hook" is NOT the mounting job', ent(noHook, 'install a cabinet hook') !== MOUNT, ent(noHook, 'install a cabinet hook'));
const noGuard = load(DB => { DB.intent_mappings.objects = DB.intent_mappings.objects.filter(o => o.keyword !== 'fish hook'); });
check('planted: hook without the fish-hook guard routes "fish hook" to mounting (why the guard exists)', ent(noGuard, 'fish hook') === MOUNT, ent(noGuard, 'fish hook'));
check('planted: hook without the guard routes "fishing hook" to mounting too', ent(noGuard, 'fishing hook') === MOUNT, ent(noGuard, 'fishing hook'));
finish();
