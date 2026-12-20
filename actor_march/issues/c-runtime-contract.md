# Actor runtime contract: turn law-without-user into a runtime mirror with a differential test

Purpose. `specs/queen/actors.t27` is sealed law (37/37 tests, current seal, 2026-10-09) that pins
the BEAM contract this project adopted: a bounded mailbox (MAILBOX_CAP 256), two lanes, selective
receive, links, monitors, an OTP supervisor tree with restart intensity and backoff, and the
Queen's own tree constants. The spec says the runtime side lives in TypeScript in
gHashTag/BrowserOS *"with no mailbox, link, monitor or restart"* (lines 28-32): "Until it does,
every rule below is a contract with tests, not a measured runtime behaviour." Measured today:
zero tree files reference MAILBOX_CAP, and 12 sibling queen specs re-pin actors constants as
literals instead of importing them (dispatch_exit.t27 measures itself against the drift trap on
purpose). Meanwhile the only in-tree "user", `cli/tri/src/main.rs:1125-1143` `cmd_actors` and
its `specs/tri/actors/metrics.t27`, watches a runtime that the tree cannot verify.

This issue turns the contract side of that gap into an artifact in THIS repository, without
touching the sealed `actors.t27`: a runtime-mirror spec that (a) names the MINIMAL surface a
runtime must implement to claim "runs the actor law", (b) holds the differential tests any such
mirror must pass against the law's sample vectors, and (c) marks each surface implemented,
mirrored (constants only) or absent, so the next march unit has a checklist instead of an
opinion. The competitor landscape measured this session says the 80/20 of supervision is
"copy the OTP semantics exactly; verify, do not invent": the runtime family to be checked
against has shipped it in different bodies (BEAM itself, Orleans virtual activation,
Cloudflare DO hibernation, Restate per-key serialization, Jido's pure core).

## Boundary
- specs/queen/actors_runtime.t27

## User Scenarios
**Given** a proposed actor runtime (the TypeScript supervisor, a BEAM node, or any future host),
**when** it claims to run the actors law beneath `specs/queen/actors.t27`, **then** the mirror
spec's checklist answers implemented / mirrored / absent per surface, and the differential tests
name exactly what a claim leaves out.

**Given** the 12 sibling specs that re-pin actors numbers as literals, **when** the mirror spec
lists the surfaces, **then** each re-pinned number is attributed to its owning law name, so a
drift shows as a failed pin instead of a silent second truth.

## Requirements
- FR-001: The mirror spec MUST NOT restate `specs/queen/actors.t27` rules; it MUST import or cite them by name.
- FR-002: The mirror spec MUST carry a surface table with a state per surface: IMPLEMENTED, MIRRORED, ABSENT; unmeasured surfaces MUST read `not measured`, never 0.
- FR-003: The differential tests MUST pin at least MAILBOX_CAP, LANE_DATA/LANE_CONTROL, the three supervisor strategies and the restart-intensity constants against the importing law.
- FR-004: Changing a number in `specs/queen/actors.t27` MUST make at least one mirror test fail (the drift trap made a test, not prose).

## Success Criteria
- `t27c test-report specs/queen/actors_runtime.t27` exits 0 with "0 failed, 0 vacuous".
- The surface table covers at least the 7 groups actors.t27 defines (identity, mailbox, lanes, calls, links, supervisors, nodes).
- The spec declares at least 1 invariant that fails when MAILBOX_CAP drifts from the importing law's name.
