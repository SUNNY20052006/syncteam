# Pass the Doodle: live updates, turn handoff and latency

This is a local implementation and verification pass. No deployment or live configuration was changed.

## Reproduced failure

A native browser test held a pen stroke through a real turn deadline. Waiting players initially received the growing stroke, but the old player continued to generate edits after their turn. The server correctly rejected those writes with `GAME_AREA_LOCKED` and closed that socket. The client then stayed blocked with pending local updates, stopped reconnecting and stopped receiving later players' artwork. Reloading hid the underlying state problem.

The earlier tests completed strokes well before handoff, so their final-result assertions did not exercise this failure. The new test inspects the receiving Konva scenes while a brush is still held, crosses the deadline with native input and verifies subsequent delivery without reload.

## Changes

- The game hook exposes an absolute local deadline derived from the server's time and the response receipt time. The once-a-second countdown is only a display; it no longer controls gesture cleanup.
- Before handoff, the active gesture, drag, resize or text edit finishes and input seals while the final saves drain. The window uses recent durable ACK times plus 100 ms, bounded to 250–1,000 ms. The status explicitly says it is saving the turn. This window is part of the configured turn duration; it does not extend the server's editing deadline.
- Pointer and transform handlers stop generating edits when the player loses permission. Explicit Pass, Pause, Skip and End also finish the host's current gesture and wait for their pending saves before submitting the action. A host skipping another player's turn cannot flush that other device's unsent edits.
- If an update still loses a policy race, the client keeps a recoverable IndexedDB copy, closes the rejected document store and reconnects a fresh editor session to the authoritative saved document. This avoids replaying rejected Yjs client clocks into a later turn. The page, route and other participants remain in place. A recovery failure still exposes the retained-copy/rejoin action.
- Empty initial synchronization no longer sends an unnecessary empty write. Actual local changes and deletions still wait for their normal durable journal ACK.
- A server that does not advertise flow control now defaults to one in-flight client update, matching the compact host's existing setting. Continuous development-server strokes therefore merge queued local changes instead of flooding the socket queue. An explicit advertised limit is still respected.

Server permissions, transactional journal fences and deadline checks remain strict. No rejected update is acknowledged as saved. Remote updates retain their remote origin; ordinary undo and IndexedDB recovery are retained. Automatic recovery resets that editor session's undo history, while its retained drawing can be downloaded from Games.

## Validation

The focused browser regression checks live growing ink on both waiting players, a held brush crossing the deadline without a socket closure, and a deliberately rejected out-of-turn write followed by automatic recovery and successful drawing on a later turn. The last case confirms the page did not reload, the forbidden shape was absent from the server and a local recovery was retained.

The final focused run also disables the server's advertised flow-control limit, exercising the development/legacy-server fallback. Earlier production-profile tests and the performance trials used the compact host's explicit one-update limit, so their effective measured flow control is the same.

The [current machine-readable report](doodle-handoff-results.json) records the completed checks and measured P95 values. Latency trials run separately from regression suites. Measurements use a compiled local HTTPS host and local MongoDB; they do not measure public Render/Atlas latency, Internet delay or an enforced free-tier CPU quota.

Source validation passed typecheck, lint, builds, client-secret scanning, 13 deployment-configuration checks and **59 relevant tests across four files**. **31 browser groups** passed: three focused handoff/recovery checks, 11 collaboration regressions, six editor/input checks, three multiplayer-game groups and eight result/library groups. The focused test passed both with the compact host's explicit limit and with no advertised limit. No page errors were recorded. Earlier full-suite counts are historical; this pass reran the relevant suites rather than claiming a fresh run of all 212 tests.

## Measured local P95 — December 29, 2026

| Workload                                                |  Visible P95 | Committed receiving-draw P95 |           Durable ACK P95 |
| ------------------------------------------------------- | -----------: | ---------------------------: | ------------------------: |
| Pass the Doodle, fresh native ink                       | **569.7 ms** |                 **569.7 ms** |              **565.9 ms** |
| Three simultaneous editors, deployment-template flags   | **437.1 ms** |                 **437.1 ms** | Not separately attributed |
| Three simultaneous editors, optimized previews/batching |  **50.7 ms** |                 **447.5 ms** |              **435.5 ms** |

The fresh-ink trial used 200 starting objects, three signed-in users, six real ten-second turns, 108 native input samples and **216 receiving-browser observations**. Input was sampled at four moves per second while drawing. It had **zero missing draws, zero missing ACKs and zero socket errors/closures**. Visible median was 421.0 ms, P99 888.0 ms and maximum 1,154.3 ms. Clock uncertainty was approximately 1.35 ms. Newly created ink uses durable Yjs delivery; geometry previews do not make it a 51 ms operation.

Each simultaneous-editor trial used 200 objects, three styled strokes as the moving subjects, an active Draw Together round and periodic reaction changes. The trials used native input at six gestures per second for 60 seconds, a 30-second warmup, 360 gestures and **720 receiving observations** per profile. Measured input rates were 6.013/s and 6.011/s. The first profile explicitly disabled `SYNC_PREVIEWS`, `SYNC_PREVIEW_AUTH_CACHE` and `SYNC_LATENCY_BATCHING`, as in the deployment template; the second enabled all three. Neither changed live settings. Clock uncertainty was approximately 1.72–1.77 ms.

**Performance acceptance is incomplete.** The default profile missed **2/720 intermediate committed positions**. The optimized profile showed **all 720 exact preview targets**, but missed **4/720 intermediate committed-only positions**. Missing committed draws retain the benchmark's 20-second penalty in percentile calculations. All transmitted updates were acknowledged; final saved positions and hard-restart replay were correct in both runs, with no transport errors or reconnections. These are intermediate-render misses, not evidence that final artwork was lost, but they still fail the strict completeness gate.

Mean host CPU was **0.231 cores** for the default profile and **0.181 cores** for the optimized profile, exceeding the configured **0.08-core acceptance budget**. Peak host RSS was approximately 164.3 MiB and 162.8 MiB; application database diagnostics measured 37.0 and 35.3 operations/s. CPU is observed usage, not an enforced limit; the workstation was charging during the trials. The memory/database gates passed, while CPU and committed-render completeness gates failed. Subsecond local P95 alone is not a capacity certification.

The older movement runner needed adaptation to the redesigned game camera: subjects now sit inside the round, the Select tool is explicitly chosen, visible hit targets are checked, and 100% zoom with integer-pixel relative input prevents native pointer-coordinate rounding from invalidating the exact-position matcher. Setup and calibration failures are retained separately in the machine-readable report. Their mismatch penalties are not presented as measured network latency. The valid trials checked each source's native position before accepting the workload and retained all genuinely missed receiving draws.

The final fallback-only amendment changes servers with no advertised limit to use one in-flight update. Timed production-profile runs already advertised one, so that amendment does not change their effective flow-control path. It was rebuilt, typechecked, linted and checked separately with the advertised limit disabled.

No new production P95 estimate is inferred from these short trials. Public hosting, database distance, clients' networks and actual CPU contention still require hosted measurements. No deployment was performed, and browser fixture listeners were stopped after verification.
