# T27 OS actor march: the autonomous actors-adoption loop

Purpose. The owner rule (2026-10-08, tracking #7851) moves the Queen and the swarm to the actor
model, in a fixed order: an MVP actor runtime runs the same workload, its tests pass, a benchmark
compares it with the current loop on the same input, the numbers go on #7851, only then a swap.
Measured on 2026-10-27 (this session, two greps and `git for-each-ref`): the law exists and is
sealed (`specs/queen/actors.t27`, 37/37 tests. current seal), while every consumer is either a
sibling spec re-pinning its constants as literals, or a runtime outside this repository that the
spec itself says has *"no mailbox, link, monitor or restart"* (actors.t27 lines 28-32). Zero tree
files implement `MAILBOX_CAP`; 23 claim refs exist, no march. This issue starts and owns the
**actor march**: an autonomous, Pareto-picked, paid and verified adoption loop, one lane wide,
that turns the weak points below into landed links and never breaks a past merge.

The march takes its take/state rules from the existing law `specs/t27os/night_take.t27`
(`may_take`, `pareto_score`) rather than restating them. Payment is march credit rows
denominated in TRI units, by the bounty language that already exists as law
(`specs/trinet/mint_authority.t27` `bounty_payable`, `specs/trinet/ledger.t27`) and under
`TRI_PAYABLE false` from `specs/automation/service_ledger.t27` v3 (#11790): internal credit rows
only, never an external mint, exchange or payout rail. A unit is paid only on a verified receipt
(a landed green link that closes a march issue, judged by the golden chain stages SPEC, GEN, SEAL,
TEST, RECEIPT of `specs/queen/golden_chain.t27`).

The first march tick also runs the weak points below as five sibling issues: the census, the
runtime contract, the bounty wiring, the `tri march` report command, and the tick that keeps
running after this session. Progress is announced in the handoff ledger
(`docs/coordination/HANDOFF.md`, records via `tri trigit handoff`, 5 fields, verified 2/2 today)
and claimed as git refs (`refs/swarm/claims/<n>`, `tri trigit claim`, exactly-one-winner CAS) so
other agents see what is claimed before they touch the same files.

## Boundary
- specs/t27os/actor_march.t27
- specs/crons/t27os-actor-march.t27
- specs/skills/t27-actor-march.t27
- .claude/skills/actor-march/SKILL.md
- docs/now/2026-10-27-actor-march-kickoff.md

## User Scenarios
**Given** an owner asleep and a swarm of other agents working the repo, **when** the march tick
fires and a stronger weak point is unclaimed and unlanded, **then** the tick claims it as a git
ref, appends one handoff record naming the task it is doing and what is already done, does one
bounded unit, verifies locally, and lands it on the golden head - never two agents on one path.

**Given** a weak point whose claim ref another agent still holds (or whose handoff state is
`doing`), **when** the march next fires, **then** it reports the hold and takes the next Pareto
unit instead, so no work is done twice.

**Given** a march unit whose verification came back red, **when** the tick writes its anomaly row,
**then** the unit is retried with a new angle at most UNSTABLE_GIVE_UP = 3 times before it is
handed back as blocked in the handoff ledger.

## Requirements
- FR-001: The march law MUST import `may_take` and `pareto_score` from `specs/t27os/night_take.t27`; it MUST NOT restate them.
- FR-002: The march MUST NOT take a unit whose issue is claimed by another agent (`refs/swarm/claims/<n>` exists and was not written by this tick).
- FR-003: A payment row MUST mention the receipt it pays for; one receipt MUST NOT be paid twice.
- FR-004: A tick MUST append at least one line to `docs/coordination/HANDOFF.md` naming the task in progress and what is already done before code changes.
- FR-005: Payment MUST stay internal credit leaning on `TRI_PAYABLE = false`; a row that would post an external transfer MUST be refused.
- FR-006: Every tick MUST list the three variants of cooperation for the next loop in its report step, in English.

## Success Criteria
- `specs/t27os/actor_march.t27` typechecks and its own `test` blocks run to completion with 0 vacuous: `t27c test-report` on it exits 0 with "0 failed, 0 vacuous".
- The launchd job answers `launchctl print gui/$(id -u)/ai.t27.actor-march` with "state: running" and a last exit code of 0.
- The handoff ledger contains at least one `doing` record naming issue numbers for all five sibling march issues.
- The batched landing runs `tri golden push` with at least 1 ready link and exit 0.
