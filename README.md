# BTNYC — BookTOM NYC

Home-service quoting platform. The single-file page is `qr.html`; the catalog is `btnyc.json`; the entity-first source is `ssot/btnyc_source.json`.

## Start here
1. `PROJECT_CHARTER.html` — the Constitution
2. `COMPONENT_LAYER_MAP.md` — architecture
3. The work: GitHub Issues (`node test_harness/tools/work_queue.js`); what changed and why: pull requests, commits and Actions runs (`node test_harness/tools/work_queue.js history --since YYYY-MM-DD`)
4. `TIMELINE.md`, `PENDING_DECISIONS.md`, `HANDOFF_CURRENT_STATE.md` — frozen history (evidence only, not instructions); ledger entries are cited as `LEGACY-LEDGER-n`

## Local setup
    npm install --prefix test_harness
    pip install -r test_harness/requirements.txt
    cd test_harness && ./run_all.sh

## For agents
See `CLAUDE.md` at the root and `.claude/` for the rules and settings.

## Live
https://tommichael88.github.io/booktomnyc/qr
