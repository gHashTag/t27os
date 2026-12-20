# Census: every pre-actor loop and thread outside specs/, with a migration order

Purpose. The owner rule (2026-10-08, #7851): "everything that runs at the same time is an actor...
no new setInterval timer, thread pool, worker counter or ad-hoc promise fan-out. A new concurrent
piece is a new actor under a supervisor." Measured on 2026-10-27 with a tree-wide grep (this
session): at least 20 pre-actor concurrency sites live outside specs/, none inventoried, none
ranked. A migration order nobody wrote cannot be followed, and the April census file would be
the one artifact every later actor unit cites. This issue owns that census and its order - it
documents where the loops are; it changes no loop itself.

Measured inventory of sites (path:line, kind) to fold into the census table on day one:
- contrib/backend/api/src/index.ts:58 (setInterval health poll), contrib/backend/api/src/middleware/rateLimit.ts:22 (setInterval sweeper)
- cli/t27b/src/main.rs:774 (worker thread pool, mutex job counter), cli/t27b/src/blockers.rs:328,333 (capture pair), cli/t27b/src/main.rs:526 (watch-build timer)
- cli/tri/src/seals.rs:262-263, 781 / payout.rs:26 / mutate.rs:2148 (thread::scope fan-outs), cli/tri/src/fpga.rs:2977-2996 (watcher thread + mpsc + 100 ms poll), cli/tri/src/main.rs:1531, 1556 (try_wait poll loops), cli/tri/src/prcheck.rs:1367, 1403 (checks poll)
- cli/dlc10/src/lib.rs: 13 sleep-poll sites (336, 339, 364, 610, 700, 796-799, 947, 966, 1446, 1849, 1899, 1916)
- tools/trinity_tri_api.py:1089 (daemon HTTP thread), tools/trinity_tri_api_session.py:342-350 (thread fan-out), tools/bees/bees.py:497-499 (per-request test threads), tools/bees/reviewer.py:144-145 (ad-hoc print/git locks)

Every one of these predates the rule: it is debt, not a new violation. The census only ranks it.

## Boundary
- docs/coordination/actor-census.md

## User Scenarios
**Given** the census table exists, **when** any actor unit later asks "which loop do I convert
next", **then** it reads the single ranked table instead of re-grepping the tree, and two agents
marching in parallel pick different entries because the table row names its holder by issue
number.

**Given** a new concurrent site added after the census, **when** the actor march tick audits,
**then** a site absent from the table is treated as an anomaly row, never silently ignored.

## Requirements
- FR-001: The census MUST list all 20 inventoried sites with path:line, kind and owning issue or `none`.
- FR-002: The census MUST order sites by Pareto score using the same impact/effort scale as the march law, and MUST say `not measured` where impact is not measured, never 0.
- FR-003: The census MUST NOT restate actor rules from `specs/queen/actors.t27`; it MUST cite them.
- FR-004: The census MUST distinguish measured numbers (with the command that measured them) from conjecture.

## Success Criteria
- The census table has at least 20 rows and at least one row per directory `contrib/`, `cli/`, `tools/`.
- A fresh grep for the listed paths of the census file on 2026-10-27 exits 0 (all paths resolve in the tree).
- The file carries at least 2 lines each of `## Boundary`, `## Requirements` and `## Success Criteria` shape itself, so the issue-shape gate keeps it open.
