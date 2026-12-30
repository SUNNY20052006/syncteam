# Playful Canvas and architecture verification — December 28, 2026

The implementation follows [the architecture status/design](implementation.md) and the preserved Playful Canvas DOCX. [Feature and API details](playful-canvas.md) describe the resulting behavior. No code was pushed or deployed.

## Functionality

The final coverage run passed 194 tests in 21 files. Backend coverage was 85.7% lines, 83.2% statements and 83.13% functions, passing the existing 80% gates. Typecheck, lint, all 13 deployment-configuration checks, builds and the client-secret scan also passed. The final four-context HTTPS browser run passed 12 groups with no page errors. It checked:

- Four editors draw four different brushes, with matching reloads and exports.
- Brush picker deep links, browser Back and local undo preserve other editors’ work.
- Styled strokes resize their geometry and preserve local undo.
- Offline brush drawing survives reload and rejoins the shared canvas.
- Reactions attach, group, withdraw and follow moved artwork.
- Sticker creation, authorized sharing, insertion, credit and library deletion.
- Authorized remix opens an independent canvas with creator credit.
- Draw Together lobby, four-player joining, authoritative pause/resume and saved rounds.
- Secret Reveal uses private local recovery, Ready and a saved shared reveal.
- Pass the Doodle orders players, advances turns and pauses a disconnected active player.
- Games page exposes six features and mobile panels keep actions within the viewport.
- Expired secret timers remain server-authoritative without a request loop.

Private streaming used Y.Array point append, and the expired-timer check made 8 session reads rather than repeatedly requesting an expired deadline. Test accounts, databases, browser profiles and outputs stayed inside the project workspace.

## Local development measurements

Each cohort has 200 objects, a target of six aggregate native gestures per second, a 30-second warmup and 360 measured gestures. Three editors yield 720 expected receiving observations; four yield 1,080. Active cohorts include a running Draw Together session, styled pen objects and a heart reaction added/withdrawn every two seconds. Before and after cohorts use identical planned inputs and separate frozen build fingerprints. The three-editor runs maintained the requested rate; both revised four-editor attempts did not. These are short workstation observations, not statistically established population improvements or an enforced CPU-quota test. The geometry probes move existing objects, including styled strokes; they do not measure fresh ink or character-edit previews.

| Cohort | Exact visible P95 ms, before → after | Committed draw P95 ms, before → after | CPU cores, before → after | Exact / committed misses, before → after |
| --- | ---: | ---: | ---: | --- |
| Three editors, ordinary canvas | 94.5 → 94.0 | 451.0 → 432.6 | 0.1686 → 0.1694 | 0 / 1 → 0 / 1 |
| Three editors, brushes + game + reactions | 210.7 → 109.7 | 519.7 → 484.9 | 0.3325 → 0.2344 | 2 / 3 → 0 / 1 |

For three active editors, visible P95 fell **47.9%**, host CPU fell **29.5%**, and database units fell from **58.1 to 39.7/s**. Committed P95 improved only **6.7%**. The ordinary-canvas difference is small and does not establish a material improvement.

| Revised cohort | Visible P50 / P95 / P99 ms | Durable ACK P95 ms | Actual gestures/s | RSS MiB | DB units/s | CPU safety gate / nominal 0.1-core fit |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Three editors, ordinary canvas | 57.3 / 94.0 / 105.4 | 404.1 | 6.010 | 127.3 | 19.8 | Fail / Above |
| Three editors, brushes + game + reactions | 66.9 / 109.7 / 132.9 | 424.2 | 6.007 | 157.7 | 39.7 | Fail / Above |
| Four editors, brushes + game + reactions | 146.9 / 302.9 / 391.3 | 627.4 | 4.803 | 159.3 | 43.4 | Fail / Above |

**Four-editor result is input-limited.** The first revised attempt achieved 5.029 gestures/s, with 11.535 seconds maximum scheduling lateness: visible P95 291.0 ms, committed P95 733.9 ms and eight missed committed draws. The repeat achieved only 4.803 gestures/s, with 14.973 seconds lateness: visible P95 302.9 ms, committed P95 750.9 ms and five missed committed draws. Both showed all 1,080 exact targets through either preview or committed rendering, acknowledged all 360 edits and passed final journal/restart checks, but failed the generator, 200 ms preview, CPU and intermediate committed-render completeness gates. The earlier four-editor run maintained 6.012 gestures/s (425.7 ms visible P95 / 465.2 ms committed P95). No matched four-editor speedup is claimed.

**Rendering completeness remains open.** Each revised three-editor trial missed one intermediate committed-position draw despite showing that exact preview target and acknowledging every edit. Final saved positions and restart replay were correct. The traces do not establish the cause of the missed render; the strict completeness gate remains failed. No failed observation was discarded or reclassified as a success. All revised runs exceeded both the 0.08-core safety target and the nominal 0.1-core free-host allocation, while passing the measured memory and database-rate gates.

[Sanitized results](playful-results.json) include every cohort’s sample counts, clock uncertainty, misses, generator lateness, resource gates and replay status. Raw traces remain in `.cache/render-atlas-<label>/results.json`. All percentiles use the full scheduled population, including the documented 20-second failure penalty. Preview success does not erase a missed committed draw.

## What changed between the builds

The architecture’s existing grouped saves, transactional lease renewal, fresh authorization and coalesced transport were retained. New metadata traffic was the avoidable overhead: reaction reads no longer replay the canvas journal, target deletion clears reactions atomically in the journal transaction, reaction insertion fences the inspected sequence, and WebSocket game revisions avoid refetching game state for a reaction. Countdown drawing uses local elapsed time with server-authoritative actions, deadline checks and a three-second recovery read. Journal-before-ACK, local undo, Y.Text and IndexedDB remain unchanged.

## Production estimate and remaining gates

Production has not been measured on this build. A planning estimate must account for network distance, the current Singapore–Mumbai database path, shared-tier contention and actual CPU throttling. The local controller budget does not enforce a Render CPU quota. The public preview switches remain unchanged and off in the deployment example.

Render currently lists 0.1 CPU and 512 MB for a Free web service. Its idle wake-up can take about a minute, which is separate from warm edit latency. See [compute limits](https://render.com/docs/compute-plans) and [free-service lifecycle](https://render.com/docs/free). A busy free-tier subsecond guarantee requires a real deployment/CPU-capped test, zero required misses and resource gates; these short local measurements alone cannot provide it.

For planning only, with previews enabled, a warm service, nearby clients and enough CPU headroom, estimate **0.2–0.6 seconds visible P95** and **0.6–1.5 seconds committed-draw P95**. These are engineering ranges allowing for network/database travel and contention, not measurements or sums of percentiles. With previews disabled, visible changes follow the durable path instead. The tested busy workload used roughly 0.17–0.26 host cores locally, so **Render Free may exceed one second and no bounded busy-session P95 is established**. Real CPU-capped and hosted tests are still needed before promising that target. Idle wake-up is separate from both ranges.

No physical-device, public-network or 15-minute endurance claim is made here.
