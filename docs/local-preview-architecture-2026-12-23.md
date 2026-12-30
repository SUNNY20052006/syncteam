# Local collaboration preview implementation

This implements the geometry milestone from [the improved architecture](real-time-collaboration.md). Nothing in this pass has been pushed or deployed. The running Render service and Atlas region have not changed. This is not a hosted performance acceptance certificate.

## What changed

The existing authenticated WebSocket now has two independent delivery paths. Small, bounded position/size/rotation samples can reach the other editors before the ordinary Yjs update finishes saving. These samples carry no save authority. The existing validated MongoDB majority/journal commit still precedes durable acknowledgement, and durable writer/recipient authorization remains fresh.

The receiving browser renders temporary geometry in a separate, non-interactive Konva layer. It reuses the actual shape renderer, including attached connector geometry and resized pen paths. First and final samples snap to their targets; intermediate motion can blend over 8–24 ms without extrapolation. The committed document remains the source for selection, exports, thumbnails, clipboard, undo and IndexedDB. Viewport PNG export temporarily restores the committed scene. Restoring a hidden base node invalidates its camera raster cache. Disposable messages update the preview layer without refreshing the whole editor. Settlement, cancellation, expiry, disconnect and authority loss remove temporary state. New objects, new ink and character-level text editing continue through the existing durable path; dedicated preview protocols for these are not implemented.

Versioned schemas reject arbitrary payloads, duplicate object IDs, unbounded coordinates and unsafe sequence numbers. The relay supplies authenticated connection identity, board-owner epoch and serving generation. Limits include 2 KiB messages, 16 objects/sample, 32 active pose entries/room, 20 move samples/s and a reserved 8 start/end samples/s per connection. Slow sockets and catch-up pause optional traffic. Older clients receive only ordinary Yjs updates. Coverage is captured at binary ingress, including first-chunk binding, and can settle only accepted, affected, exactly matching objects belonging to its contributor.

Optional cached preview authorization is fenced by a MongoDB serving lease and permission mutation barriers. Entries are bounded by token/session/guest/editor expiry and a permission revision. Role changes, board mutations, account revocation and other protected writes freeze previews before mutating permissions. An old asynchronous read cannot repopulate the cache after invalidation. A second process cannot serve cached previews under the same live lease. Cancellation stays inside its own board. A new socket clears previous generation tombstones.

Short durable windows are independently switched: isolated 5 ms, concurrent 10 ms, covered movement or large payloads 16 ms, and a covered gesture completion 0 ms when a durable slot is available. Uncovered small edits use the isolated window. The existing one-message-in-flight rule remains. CPU, database, event-loop and queue pressure increase the window toward 250 ms; sustained pressure also sheds previews. Three bad samples trigger backoff and fifteen healthy samples permit recovery.

## Switches and rollout boundary

| Switch                         | Default / meaning                                                                                                                                                                 |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SYNC_PREVIEWS=1`              | Opt in to server capability advertisement and the temporary geometry relay. Absent means off.                                                                                     |
| `SYNC_PREVIEW_AUTH_CACHE=1`    | Opt in to fenced permission snapshots. Otherwise preview checks use fresh reads.                                                                                                  |
| `SYNC_LATENCY_BATCHING=1`      | Opt in to shorter adaptive durable windows. Otherwise existing batching is retained.                                                                                              |
| `VITE_PREVIEW_INTERPOLATION=0` | Build-time switch to disable blending, retaining immediate target draws.                                                                                                          |
| `SYNC_CPU_BUDGET`              | Production default 0.08 cores; development default 0.25. Explicit 0.25 test cohorts are not free-tier resource passes. Render configuration preflight rejects a value above 0.08. |

The Render example leaves all three server switches off. Local tests enable them explicitly in isolated fixtures; the operator's development `.env` and private Render configuration were not changed. Keep them off in a public release until the measured resource and hosted gates pass.

Deploy supporting API/sync binaries with cached previews off first. Every access-changing writer must participate in the barrier before enabling it. An older frontend is supported; an older API binary that bypasses barriers cannot safely run alongside cached preview delivery. Disable previews and drain the lease before rolling back to such a binary. Never infer that an unaware legacy writer is fenced.

An uncertain HTTP mutation or disconnected writer deliberately leaves a barrier closed. At 128 abandoned barriers, a bounded sticky disable replaces further growth. Ordinary durable editing continues. Recovery requires stopping optional relay on every instance, stopping/draining permission writers, resolving uncertain mutations, then clearing the disposable `preview_authority` record under operator control and restarting with fresh permissions. Do not clear it while an old preview sender or mutation can still be active. Backup excludes this ephemeral authority; it never restores cached access rights.

## Verification and measurements

The accompanying [sanitized result summary](local-preview-results.json) records the actual local trials and their independent gates. Performance results are from three real Chromium contexts, native pointer input, a 200-object board, the compact compiled HTTPS host and an authenticated local MongoDB replica set. They exclude Internet distance, Atlas quotas, physical display scanout and an enforced Render CPU cgroup. Each gesture expects two receiving draws. Missing positions retain a 20-second penalty. First visibility, exact target, committed draw and durable ACK are separate measurements.

### Final measurements

These four trials used the same frozen compiled build, ran sequentially for 120 seconds each and excluded a 30-second warm-up. Rates are total gestures/second across the board, with all three editors taking turns. The development profile uses an explicit 0.25-core pressure target; the strict profiles retain 0.08. These are controller targets, not enforced CPU allocations. All latency figures below are milliseconds.

| Profile                                | Gestures/s | Receiving draws | Exact mean | Exact median | Exact P95 | Exact P99 | Worst receiver P95 |
| -------------------------------------- | ---------: | --------------: | ---------: | -----------: | --------: | --------: | -----------------: |
| Baseline, previews/short windows off   |          6 |           1,440 |      251.5 |        241.4 |     350.1 |     369.9 |              350.9 |
| Development, previews/short windows on |          6 |           1,440 |       25.4 |         24.5 |  **36.2** |      41.6 |               36.7 |
| Strict light                           |          1 |             240 |       18.1 |         17.1 |  **26.1** |      29.8 |               27.6 |
| Strict busy                            |          6 |           1,440 |      184.2 |        165.6 | **340.6** |     351.1 |              346.4 |

First-visibility P95 equals exact-position P95 in these discrete-gesture trials. Both receivers pass the 200 ms threshold in the development and strict-light cohorts, including timing uncertainty. The largest clock uncertainty across these four trials was 0.64 ms. This does not measure physical display scanout or continuous-motion smoothness.

| Profile      | Committed-draw P95 |  Durable ACK P95 | Average CPU cores | Sampled peak RSS, MiB | DB diagnostic units/s |
| ------------ | -----------------: | ---------------: | ----------------: | --------------------: | --------------------: |
| Baseline     |              350.1 | Not instrumented |            0.0883 |                 160.4 |                 33.61 |
| Development  |          **158.1** |            151.1 |        **0.1473** |                 162.9 |                 63.66 |
| Strict light |          **155.0** |            146.5 |        **0.0446** |                 148.3 |                 19.09 |
| Strict busy  |          **344.8** |            331.6 |        **0.0997** |                 161.0 |                 39.74 |

The development comparison improves exact-position P95 by **89.7%** and committed-draw P95 by **54.8%**. It also costs more CPU and database work; the development database rate is close to the proposed 65-unit threshold. Baseline ACK latency was not attributed per gesture, so no ACK speedup is claimed. Database units are application diagnostics, not a certified Atlas operation/quota count.

All **2,280 source gestures / 4,560 expected receiving observations** completed with zero missing first, exact or committed positions. Each run passed final journal replay and a hard host restart. The strict-busy cohort used previews for only 394/1,440 first draws; the remaining 1,046 used committed fallback after pressure. Its P95 improvement over baseline is only 2.7%, and it fails both the 200 ms and 0.08-core gates. The baseline itself also exceeds that CPU target.

Only the **one-gesture/second strict cohort** passes every measured local latency/resource gate. This does not establish a maximum supported rate: intermediate rates and additional boards were not tested here. The six-gesture development cohort demonstrates the architecture's latency benefit, but cannot be promoted as a Render Free acceptance pass. Keep public preview switches off pending resource optimisation and hosted acceptance.

The result summary retains failed iterations, including resource shedding and incomplete committed draws. An unchanged final sample could arrive after its frame had already bound an older sample. Leaving that matching overlay until expiry delayed the separate committed-draw measurement. The final client retires its own visual overlay when an accepted same-gesture settlement accompanies already matching committed geometry. It still preserves a newer, different pose, and never expands journal coverage or acknowledges a save. Final repeated figures are recorded in the result summary and the verification record.

The untimed browser fidelity suite uses a 300-object board with camera caching enabled. It checks actual preview and restored committed pixels, attached arrows, resize, rotation, scaled pen drawing, export isolation while a durable frame is deliberately held in transit, local undo, offline reload/replay and hard host restart. Its test-only WebSocket wrapper withholds a frame in the browser; application persistence is not bypassed or mocked. The owner remains unsaved until real MongoDB acknowledgement. A screenshot and PNG spot check independently verify the temporary onscreen scene versus the exported committed scene.

Serving-generation contention was tested using independent controller instances sharing MongoDB; a real overlapping deployment with separately running API/sync processes is still required. Hosted three-by-fifteen-minute trials at each workload, separate physical devices, sustained continuous-stroke latency, 2,000-object preview performance, slow-network/backlog latency, sleep/background behavior and Atlas/Render resource dashboards remain release work. Same-region Atlas migration and its encrypted backup/restore rehearsal have not been performed. No claim is made that the full architecture proposal or public sub-200 ms target is complete.
