# BTNYC — File Ownership and Collision Protocol

**Purpose:** coordinate parallel **writing**, not create another backlog or duplicate the Component Layer Map. This document is a small operational routing table. The Charter and owning specifications decide what *ought* to happen; the assigned Issue and current claim decide who may edit a file **now**. Read-only inspection and independent QA are always allowed.

## Default boundaries (until an Issue records a different handoff)

| Paths | Default writing lane | Boundary |
|---|---|---|
| `qr.html`, `modules/**`, `api/**`, `ssot/**`, `schema/**`, authored and generated catalog artifacts | Claude / assigned application implementation | `qr.html` is mixed engine + UI; do **not** assume a separate UI owner can safely edit it concurrently. Changes to `btnyc.json` go through SSOT tooling, never direct edits. |
| `CLAUDE.md` | Claude / assigned documentation implementer | Claude-specific setup and handoff. Other workflow files (`.github/**`, `test_harness/tools/work_queue.js`, detectors) belong to the current owning Issue/PR and its assigned writer, not indefinitely to the completed migration. |
| Browser and regression test files, including the previously restored real-Chrome tests | Assigned test writer for the current Issue/PR | Once a QA PR is merged, no historical PR grants perpetual ownership. Coordinate on any live overlapping claim and test/manifest collision. |
| `AGENTS.md`, `OWNERSHIP.md` | Shared governance; one claimed writer per PR | Initial proposal is ChatGPT-owned; Claude reviews for consistency with `CLAUDE.md` and Charter. |
| Other `test_harness/**`, `MASTER_TEST_SUITE.json`, `FILE_MANIFEST.json`, sidecar hash | Integrator of the current PR; **shared collision zone** | Integrate sequentially, reconcile master and manifest, restamp and rerun gate after the final merge. No concurrent restamp. |
| `PROJECT_CHARTER.html` | Operator-governed through Charter override process | Neither agent silently rewrites normative text. An approved amendment preserves its predecessor as the Charter requires. |
| `COMPONENT_LAYER_MAP.md`, cross-layer architecture contracts | Assigned architecture implementer, independently reviewed | Not an agent-specific alternate architecture map. |
| `TIMELINE.md`, `PENDING_DECISIONS.md`, `HANDOFF_CURRENT_STATE.md`, `NEXT_SESSION_BRIEF.md` | Historical evidence after Stage F cutover | Retain path, bytes/anchors and explicit freeze banners; **no routine writing**, and never use as a new claim log. |
| Technician figures, service offerings, pricing rulings | Appropriate operator/technician decisions through Issues; implementation by assigned lane | Agent may measure and propose; must not invent reserved external facts. |

## Claim and handoff protocol

1. **Claim when a collision is possible.** For files under an active parallel writer, or the shared `test_harness/` manifest/test-membership collision zone, add a concise comment to the owning GitHub Issue with `CLAIM: <agent/lane> | branch: <branch> | paths: <exact files/globs> | scope: <acceptance condition>`. Link the intended PR when available. Do **not** require a lock comment for isolated routine work without any competing writer; its owning Issue/PR already records the work. Claims are operational locks, not a second backlog.
2. **Collision check.** Before editing, inspect open PR changed-file lists and active claims for overlap. If the same file is claimed, either work read-only or agree on a handoff in that Issue. Do not rely on branch names alone.
3. **Explicit handoff.** Record `HANDOFF: <paths> | from <lane> → <lane> | current head/PR | tests/known gaps`. The receiving lane confirms by taking the new claim. An agent does not quietly absorb another's in-progress files.
4. **Integrate sequentially.** Rebase the later PR onto the new `main`, resolve shared manifests/test membership explicitly, run the regression and security checks required by that change, and post the result to its PR. `Fixes` closes an Issue only after all its acceptance criteria hold; otherwise use `Refs`.
5. **Release a formal claim when one exists.** On merge, cancellation or transfer, mark `RELEASED` in the same Issue/PR discussion. Abandoned or stalled work is not silently reassigned; link the observed branch and state.

## Branch convention

Use `workflow/<topic>` for Claude's workflow migration, `app/<topic>` for assigned application work, `qa/<topic>` for ChatGPT's bounded QA changes, and `surface/<topic>` **only if a separate surface workstream is explicitly authorized and paths are claimed**. The branch prefix describes intent; it does not grant file ownership.

## Two-front expansion

**Do not start simultaneous engine vs. surface edits merely because the code has both concerns.** Identify truly disjoint file paths and active claims before allowing parallel writing. `qr.html` currently includes presentation and orchestration: either extract a stable boundary in a reviewed PR, or serialize edits to that file. If ChatGPT implements a surface slice later, a *different* reviewer must verify it; authoring and independent QA on the same change are not the same role.

This coordination contract is reviewed when the work topology changes, not updated after every commit. GitHub Issues/PRs retain the current claims and evidence.
