# tri march: one report-only front door for the actor march status

Purpose. The user demand today: "обновляй tri cli новыми командами для ускорения работы". The fastest honest addition is REPORT-ONLY and reuses existing transport: the march move is already visible in three places measured today - the claim refs (`refs/swarm/claims/*`, 23 of them), the handoff ledger (`docs/coordination/HANDOFF.md`, `tri trigit handoff`, verified 2/2), and the payout rows. No one command assembles the march status; an agent about to take a unit today must run three separate reads. The 80/20: one `tri march` command, dispatched by the existing bash front door `scripts/tri` (an existing foreign file; report-only, never mutates, like the tri_loop department), that prints the march ladder, the held claims and the handoff head - and says what it does NOT establish.

The command must NOT restate the march law (the take/pick decision belongs to `specs/t27os/actor_march.t27` over `specs/t27os/night_take.t27`): a report from a spec-cited table reads the range, never rules. Anything the command cannot see it prints as `not measured`, per `specs/t27os/bench.t27`.

## Boundary
- scripts/tri

## User Scenarios
**Given** an agent (or the owner's terminal) before picking a march unit, **when** it runs `tri march`, **then** one screen shows the weak-point ladder with their issue numbers, which claims exist on them, the latest handoff record per march task, and the TRI row count - and a missing piece prints `not measured` with the command that would measure it, instead of 0.

**Given** two agents in two terminals, **when** both run `tri march`, **then** both commands touch nothing (report-only), so the race-free invariant of the read holds by construction.

## Requirements
- FR-001: The command MUST be dispatched from the existing `scripts/tri` bash arm set and MUST be report-only: no git mutation, no file write, no ref write.
- FR-002: The command MUST cite the law paths (`specs/t27os/actor_march.t27`, `specs/t27os/night_take.t27`) in its header, not restate their decisions.
- FR-003: Each unreadable source MUST print `not measured` naming the command that would measure it, never 0.
- FR-004: The arm MUST stay within the foreign-budget rule for the file it edits: at most 40 added lines in `scripts/tri`, no more lines added than deleted overall.

## Success Criteria
- `./scripts/tri march` exits 0 and prints at least 5 ladder rows with issue numbers and claim state per row, plus the handoff head line.
- `./scripts/tri march` in a worktree with no `.t27os` state file still exits 0 printing `not measured` for every state-derived number.
- The `'march'` arm diff on `scripts/tri` shows additions at most 40 lines and additions at most deletions in the landed commit.
