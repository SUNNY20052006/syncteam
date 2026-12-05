# Coordinator redesign implementation and latency report

November 12, 2026. The initial coordinator rollout is implemented and tested. The original PRD and the design's later rollout gates remain intact.

## Measured comparison

| Load     | Previous mean (ms) | New mean (ms) | Previous p95 (ms) | New p95 (ms) | Observed change          |
| -------- | ------------------ | ------------- | ----------------- | ------------ | ------------------------ |
| light    | 821                | 68            | 1,640             | 136          | 91.7% lower              |
| moderate | 3,627              | 168           | 7,669             | 461          | 95.4% lower              |
| heavy    | ≥ 14,651           | 2,389         | ≥ 20,000          | 8,442        | Previous result censored |

These are source-input-to-remote-Konva-scene-draw measurements from three browser editors, combined over all six sender/receiver directions. The earlier heavy mean and p95 are conservative lower bounds because 16 of 36 receiving observations missed their deadline. Its exact improvement percentage cannot be established. Missing observations in any new run are also counted conservatively at 20 seconds rather than excluded.

## Independent new runs

| Load     | Trial | Observations | Mean (ms) | p95 (ms) | Maximum (ms) | Missing | Background connected | ACKed / sent  | Converged boards | No rejections or drops |
| -------- | ----- | ------------ | --------- | -------- | ------------ | ------- | -------------------- | ------------- | ---------------- | ---------------------- |
| light    | 1     | 240          | 70        | 137      | 202          | 0       | 4 / 4                | 39 / 39       | 1                | yes                    |
| light    | 2     | 240          | 69        | 153      | 167          | 0       | 4 / 4                | 39 / 39       | 1                | yes                    |
| light    | 3     | 240          | 65        | 122      | 163          | 0       | 4 / 4                | 39 / 39       | 1                | yes                    |
| moderate | 1     | 240          | 322       | 589      | 883          | 0       | 100 / 100            | 1123 / 1123   | 25               | yes                    |
| moderate | 2     | 240          | 76        | 155      | 170          | 0       | 100 / 100            | 514 / 514     | 25               | yes                    |
| moderate | 3     | 240          | 106       | 205      | 334          | 0       | 100 / 100            | 604 / 604     | 25               | yes                    |
| heavy    | 1     | 240          | 6,106     | 10,379   | 11,687       | 0       | 400 / 400            | 36701 / 36701 | 100              | yes                    |
| heavy    | 2     | 240          | 550       | 1,631    | 3,419        | 0       | 400 / 400            | 6509 / 6509   | 100              | yes                    |
| heavy    | 3     | 240          | 511       | 1,666    | 2,469        | 0       | 400 / 400            | 6280 / 6280   | 100              | yes                    |

The new experiment used three independent fresh fixtures per traffic level, with 20 complete foreground rounds per run. Three foreground editors used real Chromium browser contexts; background traffic used authenticated WebSocket/Yjs protocol clients. Light adds four editors on one board offering two edits per second. Moderate adds 100 editors on 25 boards offering 25 edits per second. Heavy adds 400 editors on 100 boards offering 100 edits per second, with a simultaneous 400-edit burst every five rounds. Background boards start with 50 shapes. The measured canvas grows from 53 to 113 objects. The previous heavy case stopped at three rounds and 53–62 shapes after overload; the new heavy runs exercise a longer, stronger workload. Counts and per-trial distributions above must be considered alongside pooled averages.

| Load     | Trial | Timed phase (s) | Steady edits sent | Burst edits sent | Total sent/s | Largest generator lateness (ms) | Pending at phase end |
| -------- | ----- | --------------- | ----------------- | ---------------- | ------------ | ------------------------------- | -------------------- |
| light    | 1     | 14.9            | 29                | 0                | 1.94         | 500                             | 0                    |
| light    | 2     | 15.0            | 29                | 0                | 1.94         | 500                             | 0                    |
| light    | 3     | 14.7            | 29                | 0                | 1.97         | 500                             | 0                    |
| moderate | 1     | 39.9            | 998               | 0                | 25.00        | 240                             | 0                    |
| moderate | 2     | 15.6            | 389               | 0                | 24.97        | 40                              | 0                    |
| moderate | 3     | 19.2            | 479               | 0                | 25.00        | 40                              | 0                    |
| heavy    | 1     | 346.0           | 34597             | 1600             | 104.63       | 700                             | 587                  |
| heavy    | 2     | 44.1            | 4407              | 1600             | 136.30       | 470                             | 3                    |
| heavy    | 3     | 41.7            | 4173              | 1600             | 138.31       | 420                             | 37                   |

Total sent/s includes the bursts. The generator catches up delayed schedules rather than reducing its requested rate, but nonzero schedule lateness remains a limitation. Pending-at-phase-end counts are recorded before the separate drain; all ACK totals and convergence checks above are after that drain. No-rejection/no-disconnect checks alone do not establish a sustained capacity pass.

### Receiving directions

| Load     | Sender → receiver | Observations | Mean (ms) | p95 (ms) |
| -------- | ----------------- | ------------ | --------- | -------- |
| light    | 1 → 2             | 120          | 67        | 151      |
| light    | 1 → 3             | 120          | 68        | 151      |
| light    | 2 → 1             | 120          | 65        | 130      |
| light    | 2 → 3             | 120          | 65        | 129      |
| light    | 3 → 1             | 120          | 72        | 130      |
| light    | 3 → 2             | 120          | 72        | 133      |
| moderate | 1 → 2             | 120          | 166       | 483      |
| moderate | 1 → 3             | 120          | 163       | 460      |
| moderate | 2 → 1             | 120          | 174       | 448      |
| moderate | 2 → 3             | 120          | 174       | 447      |
| moderate | 3 → 1             | 120          | 164       | 455      |
| moderate | 3 → 2             | 120          | 169       | 459      |
| heavy    | 1 → 2             | 120          | 2,176     | 7,971    |
| heavy    | 1 → 3             | 120          | 2,119     | 7,670    |
| heavy    | 2 → 1             | 120          | 2,856     | 10,379   |
| heavy    | 2 → 3             | 120          | 2,862     | 10,378   |
| heavy    | 3 → 1             | 120          | 2,129     | 7,678    |
| heavy    | 3 → 2             | 120          | 2,191     | 7,970    |

Same-host resources and request paths were retained: Windows, portable Node v22.23.4, 12th Gen Intel(R) Core(TM) i5-1235U, two API processes, two sync processes, authenticated three-member MongoDB, Redis, actual Caddy/Nginx HTTPS, and hardware-accelerated Intel D3D11 Chromium. All services, generators and browsers share this workstation. No cloud resources, Docker or domain were provisioned.

An unchanged-build rerun before rebuilding measured light mean 1,233 ms / p95 3,109 ms and moderate mean 5,358 ms / p95 10,099 ms. Its heavy fixture failed during service startup before timed edits and is not treated as a latency result. This variation underscores the shared-workstation limitation. The comparison table uses the user's original reported baseline rather than selecting the slower rerun. Startup readiness allowance was increased from 30 to 120 seconds; the 20-second render deadline was unchanged. Fixture seeding moved before owner admission so the measurement does not bypass ownership fences. Measured foreground actions, browser clocks, rendering boundary, and final pixel checks stayed the same.

## What changed

- One MongoDB-fenced coordinator owns each canvas. Claims and renewals use database time; a conservative monotonic serving deadline also gates outgoing messages. Private worker discovery and hashing distribute unclaimed boards, while active boards retain their owner. A non-owner ingress tunnels the original authenticated WebSocket upgrade. Tickets remain single-use and internal endpoints are hidden from public board APIs.
- Already queued Yjs V2 updates coalesce into bounded durable batches. One sequence records the complete merged batch and bounded original source/message metadata. Each accepted source receives its original ACK only after majority/journaled commit. Invalid contributors are isolated in staged documents; valid peers can still commit. Repairs and compaction obey the ownership fence.
- Per-board serialization combines with bounded FIFO scheduling across boards: 16 interactive commits, two recovery slots, and one maintenance lane per worker. Presence no longer waits behind document commits. Redis notifications do not block the next foreground batch. Owned delivery uses direct WebSocket pushes rather than another writer's journal replay.
- Full validation remains enabled. Writer and recipient authorization still consult MongoDB; no TTL permission cache was introduced. Expired editor authority, revision conflicts and owner fencing are separate rejection causes.
- Browser presentation objects are cached by Yjs object changes, so presence/status events do not rebuild the entire document view. Ordinary rectangles no longer use sticky-note shadow rendering. Shared Y.Text, local undo and IndexedDB recovery remain unchanged.
- New stage histograms cover queue, authorization, encoding, validation, commit, fanout and database pool wait. Optional sampled traces use trusted client/message IDs and omit document content and tokens. Restores clear old serving/editor/compactor leases.

## Server component diagnostics

| Load     | Queue mean (ms) | Authorization mean (ms) | Validation mean (ms) | Commit mean (ms) | Fanout mean (ms) | Pool checkout wait mean (ms) |
| -------- | --------------- | ----------------------- | -------------------- | ---------------- | ---------------- | ---------------------------- |
| light    | 10.82           | 3.35                    | 2.93                 | 11.31            | 4.69             | 0.05                         |
| moderate | 31.25           | 9.53                    | 5.10                 | 26.75            | 14.74            | 1.59                         |
| heavy    | 2674.22         | 120.87                  | 10.33                | 353.37           | 232.79           | 6.83                         |

These are means from new server histogram deltas over each measured phase, including the background workload. They are not foreground-only timings and do not add up to the browser latency. Pool wait is per checkout rather than per batch. Binary-payload matching from the old diagnostic subset does not cover merged updates, so it is not used as the complete new delivery metric.

## Correctness checks

- Typecheck, lint, all 66 automated tests across eight files, and API/sync/web production builds passed. New tests cover competing ownership claims, worker distribution, alternate/stale writer rejection, mixed-sender journal metadata, invalid contributor isolation, recovery, expired serving authority, catch-up memory accounting while presence proceeds independently, and fenced service when new coordinator migrations are disabled.
- All 116 HTTPS browser scenarios across 12 suites passed, including Y.Text concurrent edits, local undo, offline reload/merge, permission changes, guest read-only access, thumbnails/images, routed edges, imports/exports and checkpoint restore.
- Eight backend HTTPS scenarios passed, including Redis interruption, an actual killed coordinator and durable recovery, malformed updates and memory bounds, cross-API logout, shared rate limits, and encrypted backup/restore with cleared transport leases.

After the timed comparison, final review found that independent presence could prematurely release a completed binary catch-up message's memory reservation while its commit was pending. A new blocked-commit regression failed before the fix and passed afterward. Cleanup now stays with the binary handler that owns the reservation. P2, the three-user suite and the eight backend HTTPS scenarios were repeated after that guard. A later comparison-gate correction lets already-owned canvases continue fenced service when new migrations are disabled; a dedicated coordinator test and the full check cover that final change. The latency table predates these two narrow corrections; neither changes the measured normal small-edit path with coordinator mode enabled. The 116-scenario sweep preceded the final guards.

One final-check attempt stopped during production-test replica-set index initialization with MongoWriteConcernError: operation was interrupted, before its five scenarios ran. Its log is preserved in .cache/redesign-final-check-interrupted-index.log. The unit fixture now uses the same 10-second election timeout as the existing production HTTPS fixture, and the complete check passed after rerunning. This setup failure is separate from the timed latency trials.

## Acceptance and remaining work

No-rejection/no-disconnect short-run workload criterion: met. Heavy short-run objective of mean below 700 ms and p95 below 1,000 ms in every trial: NOT MET.

The heavy trials varied substantially: two had sub-700-ms means, but every heavy trial exceeded the one-second p95 objective, and the first had a multi-second mean. Server histograms show substantial queue age and elevated commit/recipient-check costs under heavy traffic. Their different populations do not establish a complete causal breakdown of the foreground delay. The next gated work is to reduce repeated authorization work with durable revocation barriers, then repeat the provisioned capacity experiment; CPU isolation and incremental validation still require their correctness evidence. The improvement includes browser rendering changes, so it cannot be attributed solely to the backend coordinator.

Formal performance acceptance is not established. The design requires at least three ten-minute sustained runs per load and a separate provisioned experiment with browser/generator resources separated from the backend. These were shorter local comparisons. Public Internet latency, hosting limits and separate physical failure domains remain unmeasured.

Incremental validation, CPU worker isolation for very large staged documents, ordered durable authorization/revocation barriers, permission caching, autoscaling, and 100-editor admission remain later gated work. Full validation and authoritative database checks are retained. Configured Redis still needs to connect at worker startup; already running owned canvases continue during Redis interruption. The four-editor limit is unchanged. A 30-second ownership lease means fault recovery can take much longer than healthy edits.

Rollout requires all writers to understand fences or to be stopped before migrating boards. Roll back only to a compatible fenced binary. SYNC_COORDINATOR=0 creates an unowned comparison cohort; already-owned boards continue routing through fenced ownership. SYNC_BATCHING=0 selects one-message batches. Keep private advertised worker addresses reachable only inside the service network.

## Evidence

The compact record is [redesign-results.json](redesign-results.json). Complete new samples, replica convergence checks, timing histograms and clock checks are in .cache/redesign-after/results.json. Original evidence remains in .cache/redesign-baseline/original-results.json and the November 11 report. The fresh baseline rerun is in .cache/redesign-baseline/rerun. Browser and correctness logs are .cache/redesign-browser-a.log, .cache/redesign-browser-b.log, .cache/redesign-final-check.log, .cache/redesign-final-production.log and .cache/redesign-final-browser.log. The reservation regression's before/after logs are .cache/redesign-reservation-before.log and .cache/redesign-reservation-after.log. All files, profiles, tools, data and temporary output remain inside D:\SyncTeam.
