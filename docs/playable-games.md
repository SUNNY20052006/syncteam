# Multiplayer game playability

Follow-up: the [held-stroke handoff fix and current P95 measurements](doodle-handoff.md) supersede this initial playability review. The original acceptance checks below did not hold a brush across its deadline.

This follow-up fixes player admission, adds repeated doodle turns and replaces the default ordinary prompt with an original funny-prompt bank. It is local to `D:\SyncTeam`; no deployment was performed.

## Validation — December 29, 2026

Passed **212 automated tests across 22 files**, **13 deployment-configuration checks**, typecheck, lint, builds and client-secret scanning. Coverage passed the existing gates: **86.92% lines, 84.40% statements, 84.53% functions and 76.50% branches**. No threshold was lowered.

All **34 browser groups** passed: three new multiplayer acceptance groups, 11 broader collaboration/editor regressions, six real-timer game reviews, six editor refinements and eight result/library regressions. The new acceptance suite uses real invitation URLs, two simultaneous private drawings, three collaborative contributors and **nine real ten-second doodle turns**, giving three users three turns each. Waiting players' tools stay disabled; all final contributions appear in each user's result window. No browser page errors were recorded.

All five browser-fixture ports were clear after teardown. The [machine-readable verification](playable-games-verification.json) contains the test summaries, per-turn record and screenshots. No known assertions remain failing in this tested scope. These are local functional results, not a deployment or a hosted latency/capacity measurement.

## Secret drawing reveal

Game invitation links previously granted access to the canvas but left the recipient outside the session's player list. Once the host started, the join action was also closed. Opening an editing game link now joins the recipient to the session. A joined editor can enter a running Secret Reveal or Draw Together while its timer is still active. A plain canvas visitor has a visible Join round action instead of a misleading instruction to draw without joining.

Each Secret Reveal player draws in their own independent document, scoped by user, session and round. Their local recovery and private autosave do not enter the shared canvas socket or expose another player's drawing. The result saves all joined players' submitted drawings, with names above the side-by-side comparison. Both timer expiry and host End show that comparison. Existing viewer permissions are preserved; a viewer needs editing access from the owner before playing.

## Pass the Doodle

The host chooses **Turns per player** from 1 to 10, alongside seconds per turn, when creating the lobby. The UI defaults to three turns per player. Three players choosing three turns therefore play nine turns: Alex, Jamie, Morgan, Alex, Jamie, Morgan, Alex, Jamie, Morgan.

The player list is fixed when a doodle round starts. The active player alone can edit; waiting players receive a clear watching message. The prompt bar shows the current turn and total turns. Timers, explicit passes and host skips all use the same modulo rotation and final-turn completion rule. Each player keeps their selected number of turns in the next round. Older sessions without the new field keep their previous one-turn-per-player behavior.

The final turn opens a frozen combined result with the prompt. A host may still end early. Disconnect pause/resume behavior, server-side input authorization and durable journal acknowledgements are retained.

## Draw this together and prompts

The [prompt bank](../packages/shared/src/game-prompts.ts) contains **120 original funny prompts**, including a donkey giving a horse a piggyback ride, a snail getting a speeding ticket and an octopus trying to fold a fitted sheet. A new lobby receives one random shared prompt. Every joined player sees that same prompt; it is never sampled separately for each browser.

Before starting, any joined editor can use a custom prompt or request another random funny prompt. A new Draw Together round samples a different prompt; participants can change it in the lobby. The prompt is fixed while drawing so it cannot change halfway through a round. All players draw through the normal collaboration pipeline. Completion opens the prompt and frozen combined drawing over the same canvas.

## Limits

- Up to four players per session, matching the existing game limit.
- Doodle turns last 10–600 seconds; the host selects 1–10 turns per player.
- A player joining a running private/shared round receives its remaining time, not a fresh timer. Doodle players join before starting or wait for the next lobby.
- Results contain server-received artwork. Another device's unsent or offline marks cannot be included until submitted.
- No hosted latency or capacity claim is made by these functional tests.

## Screenshots

- [Invited player's private drawing](screenshots/playable-games/secret-invited-player.png).
- [Robot and donkey comparison](screenshots/playable-games/secret-two-player-comparison.png).
- [Three-player Draw Together result](screenshots/playable-games/draw-together-three-player-result.png).
- [Three turns per player lobby](screenshots/playable-games/doodle-three-turns-lobby.png).
- [Second doodle cycle](screenshots/playable-games/doodle-second-cycle.png).
- [All nine turns combined](screenshots/playable-games/doodle-nine-turn-result.png).
