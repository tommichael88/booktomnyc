#!/usr/bin/env node
/**
 * verify_sink_scope_routes.js -- Issue 100 (operator ruling): swapping an existing fixture on its existing plumbing is offered; new supply or drain infrastructure is not. A scope ruling, not a price.
 *
 * Before: "replace the sink" was quoted as Faucet Drip Repair ($50) and "replace my kitchen sink" / "swap the bathroom sink" as Under-Sink Leak Repair ($75): neither is what was asked.
 *         Nothing said new lines are not offered: "run a new water line to the sink" and "relocate the sink" were quoted like any other plumbing job.
 * After:  a sink swap takes the general plumbing install intake that "install a sink" already takes (no sink-specific price was chosen); a part of the sink (trap, faucet) keeps its own route;
 *         the authored verb `new_plumbing_lines` declines new supply/drain lines the way painting is declined, and (its offering authors `blocks_quote`) it is ALWAYS an answer with no price and no Add:
 *         new lines are a prerequisite of a sink swap, not a separable extra, so "install a sink where there is no plumbing" is not quoted either (independent QA on PR 119: a priced quote for a job with no existing
 *         plumbing is not the swap the ruling offers). The general plumbing intake that "install a sink" takes is unchanged; this PR authorises no new price for a sink swap.
 * Counterexamples (planted): without the `replace sink` object a sink swap is a faucet repair; without `replace sink trap` the trap swap leaves P-Trap Cleaning; without the verb nothing is declined.
 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = process.env.QR_ROOT || path.resolve(__dirname, '..');
const { check: _check, finish } = require('./_shared.js'); const check = (l, c, d) => _check(l, c, d);
const { engine } = require('./_engine.js');
function load(mod) {
    const DB = JSON.parse(fs.readFileSync(path.join(ROOT, 'btnyc.json'), 'utf8')); if (mod) mod(DB);
    const sb = { DB, SERVICE_DATA: DB, window: { DB }, console: { log() {}, warn() {}, error() {}, info() {}, debug() {} } }; sb.global = sb; vm.createContext(sb);
    vm.runInContext(engine().wrapper, sb); sb.initNlpSets(); if (typeof sb.refreshNlpPreviewBindings === 'function') sb.refreshNlpPreviewBindings(); return sb;
}
const run = (sb, t) => sb.executeWorkflow(sb.collectBookingContext_freeText(t), sb.DB);
const where = (sb, t) => { const r = run(sb, t); return (r.entity && r.entity.id) || r.entityType; };
const E = load();
const INSTALL = run(E, 'install a sink');
check('"install a sink" is the general plumbing install intake (the reference price for a swap)', INSTALL.entityType === 'dynamic' && INSTALL.quote.laborEstimate > 0, INSTALL.entityType);
const SWAP = ['replace the sink', 'replace my kitchen sink', 'replace a sink', 'replace the bathroom sink', 'swap the bathroom sink', 'swap out the sink', 'replacing the sink', 'replace kitchen sink'];
for (const t of SWAP) { const r = run(E, t); check(`"${t}" takes the general plumbing install intake at the same price as "install a sink", and is not declined`, r.entityType === 'dynamic' && r.quote.laborEstimate === INSTALL.quote.laborEstimate && !r.unsupportedTrade, r.entityType + ' $' + (r.quote && r.quote.laborEstimate) + ' ' + JSON.stringify(r.unsupportedTrade && r.unsupportedTrade.id)); }
const KEEP = { 'replace sink trap': 'p_trap_cleaning', 'replace the sink trap': 'p_trap_cleaning', 'replace the sink faucet': 'faucet_repair_drip', 'replace the toilet': 'toilet_flapper_or_fill_valve_replacement', 'replace the shower head': 'shower_head_replacement', 'sink trap is leaking': 'p_trap_cleaning', 'my sink trap is clogged': 'slow_drain_clearing' };
// These pin that THIS change did not move them (blast radius). They are NOT claimed correct: P-Trap Cleaning is not a trap replacement and a flapper/fill-valve service is not a toilet replacement
// (independent QA on PR 119); whether those requests deserve a better route is a separate finding, not endorsed here.
for (const t in KEEP) check(`"${t}" is unchanged by this change (${KEEP[t]}; pinned for blast radius only, not claimed to fulfil the request)`, where(E, t) === KEEP[t], where(E, t));
check('"replace the lock" keeps its route (a dynamic quote, not declined)', where(E, 'replace the lock') === 'dynamic' && !run(E, 'replace the lock').unsupportedTrade);
// new supply / drain infrastructure is declined
const NO = ['run a new water line to the sink', 'run a new drain line for the sink', 'relocate the sink', 'move the sink to the other wall', 'repipe the kitchen', 'extend the plumbing to the garage', 'reroute the plumbing'];
for (const t of NO) { const r = run(E, t); check(`"${t}" is declined as new supply/drain work (answer, no price)`, !!r.unsupportedTrade && r.unsupportedTrade.id === 'new_plumbing_lines' && r.unsupportedTrade.mode === 'answer', JSON.stringify(r.unsupportedTrade)); }
const MIXED = ['install a sink where there is no plumbing', 'replace the sink, there is no existing plumbing there', 'install a utility sink in a basement with no existing plumbing', 'replace sink, there is no existing plumbing'];
for (const t of MIXED) { const r = run(E, t); check(`"${t}" is answered, not priced: new lines are a prerequisite (mode answer, so the page shows the decline with no price and no Add)`, !!r.unsupportedTrade && r.unsupportedTrade.id === 'new_plumbing_lines' && r.unsupportedTrade.mode === 'answer' && /can't quote this one/i.test(r.unsupportedTrade.message), JSON.stringify(r.unsupportedTrade)); }
const noBlock = load(DB => { delete DB.negation_library.action_conjugations._extra_actions_not_tied_to_service_type.new_plumbing_lines.offering.blocks_quote; });
for (const t of MIXED) check(`planted original (blocks_quote removed): "${t}" is quoted with a notice (mode notice) -- the defect QA named`, (run(noBlock, t).unsupportedTrade || {}).mode === 'notice', JSON.stringify((run(noBlock, t).unsupportedTrade || {}).mode));
// the flag decides nothing about a verb that does not author it: painting beside a mapped verb is still a quote with a notice
check('a verb that does not author blocks_quote still quotes the rest with a notice ("patch the wall and paint it": painting is not blocking)', (() => { const u = run(E, 'patch the hole in the wall and paint it').unsupportedTrade; return !!u && u.id === 'paint' && u.mode === 'notice'; })(), JSON.stringify(run(E, 'patch the hole in the wall and paint it').unsupportedTrade));
// a swap on plumbing that is already there is never declined or blocked
check('a swap stated on existing connections is quoted and not declined ("replace the sink, the plumbing is already there")', ['replace the sink, the plumbing is already there', 'swap my kitchen sink, same hookups', 'replace the bathroom sink on the existing plumbing'].every(t => !run(E, t).unsupportedTrade), ['replace the sink, the plumbing is already there', 'swap my kitchen sink, same hookups', 'replace the bathroom sink on the existing plumbing'].map(t => JSON.stringify(run(E, t).unsupportedTrade)).join(' | '));
check('the decline names what IS offered (a fixture swap on existing plumbing)', /fixture/i.test(run(E, 'relocate the sink').unsupportedTrade.message));
check('painting is still declined by its own verb (the new verb did not displace it)', (run(E, 'paint my living room').unsupportedTrade || {}).id === 'paint');
check('a plain sink swap or install is never declined as new lines', ['replace the sink', 'install a sink', 'replace the faucet', 'clean the sink trap', 'replace the toilet'].every(t => !run(E, t).unsupportedTrade));
// planted originals
const noObj = load(DB => { DB.intent_mappings.objects = DB.intent_mappings.objects.filter(o => o.keyword !== 'replace sink' && o.keyword !== 'replace sink trap'); });
check('planted original (no `replace sink` object): "replace the sink" is a faucet repair, not the install intake (this is the defect)', where(noObj, 'replace the sink') === 'faucet_repair_drip', where(noObj, 'replace the sink'));
check('planted original: "replace my kitchen sink" is an under-sink leak repair', where(noObj, 'replace my kitchen sink') === 'leak_under_sink_repair', where(noObj, 'replace my kitchen sink'));
const noGuard = load(DB => { DB.intent_mappings.objects = DB.intent_mappings.objects.filter(o => o.keyword !== 'replace sink trap'); });
check('planted: without the trap guard "replace sink trap" leaves P-Trap Cleaning for the sink install intake (why the guard exists)', where(noGuard, 'replace sink trap') === 'dynamic', where(noGuard, 'replace sink trap'));
const noVerb = load(DB => { delete DB.negation_library.action_conjugations._extra_actions_not_tied_to_service_type.new_plumbing_lines; });
check('planted original (no verb): "run a new water line to the sink" is not declined (this is the defect)', !run(noVerb, 'run a new water line to the sink').unsupportedTrade);
check('planted original (no verb): "relocate the sink" is not declined', !run(noVerb, 'relocate the sink').unsupportedTrade);
finish();
