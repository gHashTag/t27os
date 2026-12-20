# TRI bounty seat: pay march credit only on a verified receipt, wired to the ledger law that exists

Purpose. The owner demand (2026-10-20 swarm focus, and today: "пей за полезную работу, децентрализовано, $TRI, по правилу Парето") needs a bounty seat that already has law and lacks a host. Law measured today:
`specs/trinet/mint_authority.t27` names bounties in its own language - *"for admitted, verified work or a posted bounty"*, `bounty_payable` (line 274), a test mint of "a bounty of 500 mTRI posted on task 8932" (383-435) - and refuses every untethered mint: "Today... no emission schedule is published... so every mint is refused" (52-54). `specs/trinet/ledger.t27` (#8611/#8613) owns the settlement outcomes (OUT_CREDITED, OUT_REJECTED_AND_SLASHED, OUT_ALREADY_SETTLED_NOT_CHARGED and friends). `specs/automation/service_ledger.t27` v3 (#11790) pins the one-door money path with `TRI_PAYABLE = false` (docs/now/2026-10-23-service-ledger-one-door-money-path.md:8-17). `specs/verified/payout.t27` + its network family own attribution and quorum, and `cli/tri/src/payout.rs` already hosts `tri payout` over git history and lab receipts.

What does not exist measured: a bounty ROW flow for the actor march. The competitor landscape says the differentiator nobody sells is payment tied to a *verified artifact*: agent-labor rails in 2026 (Algora, Gitcoin, Agent Bounties on Base, x402) pay on human merges, escrow or deterministic verifiers, and The Colony measured ~48% of "oracle-verified" jobs never settle. The 80/20 here: pay in OLD internal credit rows only, each row naming the receipt hash of a landed green link (`refs/golden/head` chain stages SPEC, GEN, SEAL, TEST, RECEIPT), idempotent per receipt, capped, with the sink pool the token-wallet spec already designates - and stay OFF the external token rails until the internal economy measurably changes agent behaviour (TRI_PAYABLE false, no mint, no bridge move).

## Boundary
- specs/tri/bounty.t27

## User Scenarios
**Given** a march unit landed green with a receipt hash, **when** the host asks the bounty law to credit the unit's agent, **then** exactly one row is appended naming kind, issue, amount in TRI units and the receipt hash, and the same receipt hash asked again answers ALREADY_SETTLED_NOT_CHARGED - no double pay.

**Given** a bounty_of task whose verification came back red after a row was provisional, **when** the unit is sent back (golden chain SEND_BACK), **then** the row is slashed by the trinet ledger law the spec cites, so a red unit never keeps its credit.

**Given** a request to credit a row without a receipt hash or beyond the pool cap, **when** the host builds it, **then** the row is refused with the named reason, nothing is appended.

## Requirements
- FR-001: The bounty law MUST settle rows in the trinet ledger outcomes vocabulary (credit, slashed, already-settled), citing `specs/trinet/ledger.t27` - never a second outcome vocabulary.
- FR-002: One receipt hash MUST pay at most one row an epoch; the idempotency check MUST be a decision function with its own test.
- FR-003: The law MUST refuse a row whose amount exceeds the pool cap for its epoch and a row without a receipt hash.
- FR-004: The bounty row MUST be internal credit: the spec MUST carry TRI_PAYABLE_FALSE = true and refuse any row that reaches an external chain, exchange or bank.
- FR-005: Slashing MUST follow the trinet ledger kutje for a red receipt.

## Success Criteria
- `t27c test-report specs/tri/bounty.t27` exits 0 with "0 failed, 0 vacuous", and at least 3 test blocks prove idempotency, refuse-without-receipt and cap refusal.
- The spec names `specs/trinet/mint_authority.t27` bounty language in its header comment and `specs/trinet/ledger.t27` in its settle vocabulary section.
- At least 3 seeded rows exist for the 2026-10-27 kickoff receipts in `~/.t27os/actor_march/ledger.tsv`, each naming a real landed receipt or an issue number being landed in the same batch, and re-running the seed command prints ALREADY_SETTLED for all 3.
