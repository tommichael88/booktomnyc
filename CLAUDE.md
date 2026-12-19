# BTNYC — Agent Instructions

Work lives in **GitHub Issues**; what changed and why lives in **pull requests, commits and Actions runs**. Markdown ledgers are no longer written.

## Start here
1. `PROJECT_CHARTER.html` — product direction and architectural law (`R-`, `P-`, `G-`). When sources conflict, apply `G-GOVERN-PRECEDENCE` and surface the specific disagreement.
2. `COMPONENT_LAYER_MAP.md` — which module owns which concern. A change goes in the owning layer.
3. The work: `node test_harness/tools/work_queue.js` (open Issues grouped by kind; `--kind architecture`, `--json`). What merged lately: `node test_harness/tools/work_queue.js history --since YYYY-MM-DD`; what was tried, rejected, reversed or learned: add `--lessons` (closed-unmerged PRs, `lesson`/`reversal` Issues, decisions, partial fixes) and follow the links to the PR/Issue/CI. `gh issue list` fails in Claude Code sessions (GraphQL is blocked); the tool uses the REST API.
4. The Issue you were pointed at, and the PRs/commits it links. Read an Issue's "Evidence" links before acting on its claims: `A`/`L` evidence means named code exists / the old ledger said so, not that behaviour was re-measured.

## Frozen history (evidence, not instructions)
`PENDING_DECISIONS.md`, `TIMELINE.md`, `HANDOFF_CURRENT_STATE.md` and `NEXT_SESSION_BRIEF.md` are frozen and labelled so. Do not author to them and do not treat them as a task list. Read one only when an Issue or the Charter points at it. Ledger entry numbers are written `LEGACY-LEDGER-n` (never a bare `#n`, which GitHub links to an unrelated Issue/PR); a ratchet cites a new filing as `issue:n`.

## Working rules
- One bounded customer-facing slice per PR. State the before/after behaviour and a counterexample that fails without the fix. Smallest correction in the owning layer.
- PR body: `Refs #n` while any "done when" item is open; `Fixes #n` only when the PR completes all of them. Put the verification in the PR (the Actions run, the measurement). Do not add a Markdown diary.
- When something material happens (an approach rejected or reverted, a decision overturned by a counterexample, a failure root-caused), write one short note once: the PR's "Outcome / learning" (2-5 lines, link the evidence), or a `lesson` Issue if it outlives the PR; write the conclusion before closing a PR unmerged. Everything else is derived. An unexplained flaky run is not a lesson.
- A question only the operator can answer is a `decision-needed` Issue with a **Default in force**; work proceeds on the default. Ordinary engineering choices are yours (`G-GOVERN-AUTONOMY`); do not ask the operator to approve implementation.
- `btnyc.json` is never hand-edited or `Read` (1.9 MB): query with `jq` or `ssot/` tools; write via `ssot/` tools. A price or label change is a behaviour change: record the measurement.
- The Charter is amended only through `G-GOVERN-OVERRIDE`, old text preserved.

## Operator questions (exact format; `btnyc_responses` reads it)
The operator answers from a form built out of these. Post the question as the Issue body or as a comment, label the Issue `decision-needed`, and keep this shape (`123` = the Issue number):

```markdown
### Decision 123: what should a hook cost?
- **A (recommended): keep $75.** No new price is invented.
- **B: a dedicated hook service at a price you name.** Needs a new service.
- **C: Other.**

### Decision 123 copy: what should the decline text say?

Default in force: A.

### TL;DR — OPERATOR RESPONSE
Reply `123: A`, `123: B <price>` or `123: C <your note>`. Optional: `123 copy: <wording>`.
```

- One `### Decision <key>:` heading per question. The key is the Issue number, plus one lower-case word for each further question. One `- **A: ...**` bullet per choice.
- One TL;DR block, last, with every reply written in full inside backticks. `<...>` marks input the operator must type. Put `Optional:` directly before an optional reply.
- To change a question, post it again in full. A comment without a TL;DR block is only a note. Never give a letter a new meaning under the same key; use a new key.
- An answer is a comment by the repository owner whose lines start `<key>: <value>`; one carrying `btnyc-response` was submitted by the operator. Agents never write that marker or start a comment with `<key>:`. Once the answer is recorded, remove `decision-needed`.

## Gate (evidence, not a green count)
`.github/workflows/application-suite.yml` runs on every PR, every push to `main`, and on demand (input `only` runs one test). It compares with the latest committed baseline (`archive/suite_T198.tsv`). Read its comparison before claiming a change is verified: no new pass→fail, red→worse, silent removal or unacknowledged environment gap. Do not describe the whole suite as passing; the known reds are not your change's defects. A tool-less checkout cannot run the jsdom tests: use the workflow; never edit a test to fit. Offline, stdlib-only: `node test_harness/verify_workflow_contract.js`.

## The tree in one look
- `qr.html` — deployed page; some blocks remain inline and are canonical (check the Layer Map). `modules/` — externally loaded modules; do not assume a module file is the deployed source.
- `btnyc.json` — runtime catalog. `ssot/` — authored source, derived candidate, migration. `schema/` — **the canonical schema** (root `btnyc_schema.json` is stale).
- `test_harness/` — `MASTER_TEST_SUITE.json` is membership (`node test_harness/tools/master_edit.js`); `FILE_MANIFEST.json` re-stamps with `node test_harness/verify_file_integrity.js --update`. `api/` — chat handler.
- `legacy/`, `archive/`, `deprecated/`, `ssot_t147_scripts/`, `page_template/` — historical; do not edit or read by default. Branches `master`, `legacy-archive`, `fix/charter-compliance-qr` and `archive/precleanup/*` are never deleted without an explicit operator ruling.
- Hazards: `qrqrqr.html` is an older snapshot of `qr.html`: do not read or edit. `Privacy Policy.html`/`PrivacyPolicy.html` are not the page's privacy link target. `GIT_HEAD.txt`, `innerhtml_audit.json` are build artifacts.

## When a rule and the code disagree
Report what the code does, what the owning specification requires, what the Charter protects, and the evidence. Correct the responsible source or surface a real governance conflict; do not silently prefer a test, a stale handoff or a workaround.

## Close every session with
1. what improved for the customer; 2. what was verified and what remains unverified; 3. which commit/PR holds the change; 4. whether anything actually requires the operator's decision (if not, say exactly "No operator approval required."); 5. the next smallest worthwhile customer-facing improvement.

Model: Sonnet 5.5 for everything; keep the care any document asks for and do not report it as an operator decision.
