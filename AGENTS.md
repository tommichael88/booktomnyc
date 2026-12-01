# BTNYC — Cross-Agent Operating Contract

This file defines **agent coordination**, not business rules, deployment instructions, or an additional backlog. The authoritative sources remain `PROJECT_CHARTER.html` (governance), `COMPONENT_LAYER_MAP.md` (layer ownership), the authored SSOT and schemas (business/technical contracts), GitHub Issues (open work and decisions), and PRs/commits/Actions (outcomes and evidence). Follow `CLAUDE.md` for Claude-specific setup; this file does not override the Charter.

## Fresh-session start
1. Read the Charter and Component Layer Map for the work in question. Read the active GitHub Issue and linked PR/CI evidence, then check `OWNERSHIP.md` for write boundaries.
2. When parallel work is active, inspect current claims on the owning Issue or coordination Issue #30 **before** modifying files. A claim in an old chat is not a current claim.
3. Historical `TIMELINE.md`, `PENDING_DECISIONS.md`, `HANDOFF_CURRENT_STATE.md`, and `NEXT_SESSION_BRIEF.md` are preserved evidence after workflow cutover, **not** active work queues. New important wins, failed approaches and lessons are recorded once on their owning PR/Issue and retrieved through GitHub, not appended to another diary.

## ChatGPT: independent QA by default
**Owns:** critical review of proposed changes; source-level Charter/architecture checks; counterexample and regression analysis; classification/provenance sampling; issue↔PR↔CI cross-checks; clear QA findings on the owning PR or Issue. May author a **separately claimed**, bounded QA-only test or coordination change on a `qa/*` branch. Existing QA browser-test work is draft PR #29; do not treat it as merged.

**Does not own by default:** `qr.html`, application or pricing engines, `modules/`, `api/`, `ssot/`, authored catalog or schemas, production deployment, the migration branch, or Charter rulings. Do not edit those paths, fix Claude's PR in place, or merge another agent's work without an explicit task/claim and review. A future UI/surface implementation role requires an explicit Issue-scoped handoff; `qr.html` currently mixes engine and presentation.

**Reports:** one actionable review on the relevant PR/Issue, distinguishing verified facts from unverified risks and stating blockers vs follow-ups. Include exact file/line or test, reproducible counterexample, and proposed acceptance condition. Summarize only meaningful milestones in #30. Do not imply continuous monitoring, scheduled delivery, or action in a separate agent session.

## Claude: implementation lead by default
Claude owns the current workflow-consolidation implementation (draft PR #98) and subsequent assigned application/SSOT work, with normal regression, Charter and PR evidence duties. Respect ChatGPT's claimed QA-only files until explicit handoff; request an independent review rather than self-certifying a new contract.

## Shared safety
A file is not permanently owned because an agent once touched it. **One active writer per path per work slice**; define the claim on the Issue before writing. Charter text, operator-reserved business facts and historical evidence are governed/frozen, not freely editable by either agent. See `OWNERSHIP.md` for path boundaries, claims, handoffs and integration order.

## End of a work slice
Post: customer/engineering outcome; what was tested and not tested; PR and CI links; significant win/loss/lesson once; outstanding obligations and whether an operator decision is truly required. No duplicate status ledger.
