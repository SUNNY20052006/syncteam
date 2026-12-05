# Sync architecture redesign

Date: November 12, 2026
Status: initial coordinator and batching rollout implemented; browser presentation optimized; short-run validation recorded in the [implementation report](redesign-report.md). Heavy-load acceptance and later gated phases remain incomplete.

For the selected zero-budget portfolio deployment, follow the [Render + Atlas architecture](render-atlas-architecture.md). Its smaller three-editor workload and proposed subsecond p95 gate do not replace or satisfy the heavy-load and 100-editor goals in this roadmap.

This document defines the architecture to implement for lower collaborative editing latency. The first release targets the existing three-editor workload under heavy background traffic. A later, separately verified stage supports up to 100 editors on one canvas.

The source [PRD](../SyncTeam-PRD.md) remains unchanged. [Architecture and engineering decisions](architecture.md) describes current behavior. This document describes the intended replacement and its rollout gates. Proposed timings are budgets and objectives, not measured results or revised forecasts.

### Follow-up progress — November 15

Bounded worker-thread validation and server-derived dirty-object property validation are now implemented. Global roots, encoded size, object/order limits and conflict metadata are still validated for every batch; unresolved CRDT dependencies are refused. Full/incremental differential tests and invalid-contributor isolation are recorded in the [current report](remaining-work-report.md). New pen strokes append Y.Array deltas. Fresh writer/recipient reads coalesce only before the read begins, without a reusable permission cache. The five-second owner lease and optional-Redis cold startup have measured recovery tests. Ordered authorization-control events/barriers, sustained provisioned acceptance and the separately gated 100-editor expansion remain outstanding.

### Historical implementation progress — November 12

The [implementation report](redesign-report.md) preserves the measured comparison and limitations. This status does not change the design budgets or exit gates below.

| Phase | Current evidence and remaining gate                                                                                                                                                                                                                                                                            |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0     | Stage histograms and sampled source-message traces added. An unchanged-build baseline rerun completed light and moderate; its heavy fixture failed at startup before timed edits. The original reported baseline is preserved.                                                                                 |
| 1     | MongoDB-clock owner leases, epoch fences, private worker discovery, board routing and expired-serving checks implemented. Competing claims, alternate/stale writers, replacement recovery and killed-owner HTTPS tests pass.                                                                                   |
| 2     | Bounded durable batches, original-message ACKs, invalid-contributor isolation, direct committed fanout, FIFO scheduling and separate presence/maintenance paths implemented. Correctness tests pass; repeated short comparisons do not establish the sustained capacity gate.                                  |
| 3     | Browser object presentation caching and rectangle rendering optimized. Full document validation remains enabled; differential validation work has not established a safe incremental replacement. Large recovery and maintenance have separate concurrency lanes, but CPU work still runs in the sync process. |
| 4     | Authoritative MongoDB writer and recipient checks retained. Durable authorization control events, revocation barriers and permission caching remain pending.                                                                                                                                                   |
| 5     | Three short trials per load recorded. Ten-minute sustained acceptance and a separately provisioned experiment remain pending; no public deployment was provisioned.                                                                                                                                            |
| 6     | Four-editor admission limit retained. No 100-editor capacity claim, gateways or content partitions.                                                                                                                                                                                                            |

## 1. Outcome and scope

The initial performance objective is a **mean input-to-remote-canvas-draw latency below 700 ms**, with a working design target of **400–600 ms**, and **p95 below 1,000 ms** under the defined heavy workload. All participants must remain served; dropping users or omitting slow observations cannot establish a pass.

The heavy workload is three browser editors on the target canvas, plus 400 background editors across 100 other canvases, offering 100 background edits per second and a simultaneous 400-edit burst. Background canvases begin with 50 shapes. Preserve the original foreground actions and measurement boundaries for comparison. The [latency report](three-user-latency.md) specifies the baseline in full.

These objectives apply to healthy operation within a measured capacity envelope. Database elections, owner failover, network partitions, arbitrary overload, and large offline recovery have separate correctness and recovery measurements. They remain visible in reports and are not covered by a universal 700 ms maximum. The PRD's more ambitious latency target remains a future requirement; this milestone does not replace it.

Initial scope includes board ownership, durable batching, workload isolation, permission synchronization, bounded validation, browser delivery, instrumentation, and safe rollout. It retains the current four-editor admission limit. Raising that limit to 100 is a later stage, not an incidental configuration change.

## 2. Evidence and working hypotheses

The November 11 report measured the following:

| Load     | Mean remote draw latency |                p95 | Missing observations |
| -------- | -----------------------: | -----------------: | -------------------: |
| Light    |                   821 ms |           1,640 ms |              0 / 240 |
| Moderate |                 3,627 ms |           7,669 ms |              0 / 240 |
| Heavy    |       At least 14,651 ms | At least 20,000 ms |              16 / 36 |

In the matched moderate-load diagnostic subset, send-to-receive averaged 3,592 ms and receive-to-draw averaged 67 ms. The light-load receive-to-draw mean was 321 ms, so browser work also needs a budget. These subsets are not interchangeable with the complete end-to-end sample.

Current code permits multiple sync nodes to validate and write the same board. Each write compares the validated board sequence, and a conflict can trigger reconciliation, another document copy and validation, and another commit attempt. Sender and recipient authorization also perform database reads along the delivery path. Presence, document messages, and some maintenance share a room's processing chain.

These are plausible sources of contention and delay, not established causal measurements. `STALE_REVISION` currently covers both revision mismatch and an invalid editor lease. Instrument those causes separately before assigning their contribution. All baseline services, database members, browsers, and generators shared one Windows computer; CPU and storage contention may require additional capacity as well as architectural changes.

## 3. Target topology

A board has one active **server coordinator**. This is a server process, not an editing user or the board's human owner. A worker hosts multiple coordinators, with independent board queues and shared, bounded resource scheduling. Different boards can run concurrently on different workers.

```mermaid
flowchart LR
    B[Browser editors] -->|Authenticated updates| R[Board-aware routing]
    R --> O[Active board coordinator]
    O -->|Validated bounded batch| J[MongoDB journal transaction]
    J -->|Durable commit| O
    O -->|Committed updates and ACKs| B
    A[API and permission control] -->|Durable control events| O
    J -.-> W[Checkpoint and maintenance workers]
```

The coordinator owns the live Yjs document, document revision, authorization view, client connections, and batch scheduling. MongoDB remains the authority for committed edits, ownership fences, editor admission, and access-control changes. Redis can accelerate discovery and notifications, but correctness must survive its interruption.

Normal same-board delivery uses direct WebSocket pushes after commit. A Redis hint followed by another node's database replay is a recovery mechanism, not a mandatory hop for each foreground edit.

## 4. Correctness invariants

1. No update ACK or committed document broadcast occurs before its MongoDB transaction completes with `w: 'majority'` and `j: true`.
2. Every document-changing writer, including repair and restore paths, obeys the active ownership fence. A stale worker cannot commit through an alternate endpoint.
3. An ACK identifies committed document content. Losing an ACK may cause a retry; replay must remain idempotent. Exactly-once network delivery is not assumed.
4. Checkpoints and journal pruning retain fenced, transactional compaction. A sequence cutoff alone never authorizes deletion.
5. Authorization covers both writers and recipients. Cached permissions alone are insufficient to establish revocation safety.
6. Y.Text character edits, local-only undo origins, scalar conflict behavior, and local IndexedDB recovery remain intact.
7. Presence can replace obsolete presence. Document updates cannot be dropped as if they were cursor positions.
8. A latency pass requires the offered workload to be sustained. Rejections, suppressed sends, disconnects, retries, and missing draws remain part of the result.

## 5. Ownership, routing, and failover

### Ownership record

Add logically equivalent fields to the authoritative board control record: `syncMode`, `ownerNodeId`, `ownerEpoch`, and `ownerLeaseUntil`. The epoch increases on each new ownership claim. The exact schema and indexes are finalized during the ownership implementation; all append transactions must participate in the same atomic fencing decision.

Claim and renew ownership using MongoDB's clock and atomic conditional updates. An append transaction must verify the current node and epoch, an unexpired owner lease, the validated document sequence, and the applicable writer authorization/editor lease. An old process cannot extend a replaced claim. A new owner loads the committed checkpoint and retained journal before accepting edits.

Owner leases and existing editor leases serve different purposes. Ownership selects the server allowed to write. Editor leases enforce who may edit and the concurrent-editor limit. Both remain required.

### Routing and serving

The authenticated ticket/routing path resolves a board to its current owner. Cached routes carry an epoch and expire or invalidate on ownership changes. A non-owner routes or redirects through a controlled internal mechanism; it does not become another writer. Reconnects retain normal ticket validation and membership checks.

Routing is an optimization; the database fence is the write authority. Hashing a board ID to a worker without a lease is insufficient during worker replacement or topology changes.

A worker must also stop serving on an expired or uncertain serving lease. A database fence alone cannot prevent an isolated worker from broadcasting old in-memory data. Every send path checks the current local serving generation; reconnect/resume after a pause requires authoritative revalidation. Lease safety must use conservative monotonic deadlines accounting for request transit and clock uncertainty, rather than an unchecked wall-clock comparison. Owner and authorization serving leases need race tests before enabling cached recipient checks.

### Recovery cases

| Event                                          | Required behavior                                                                                  |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Owner crashes before commit                    | No ACK; the client retains local changes and resends after reconnect.                              |
| Owner crashes after commit but before delivery | Replacement replays the journal; client retry is safe even if the previous commit succeeded.       |
| Transaction outcome is uncertain               | Do not report success or broadcast speculative state; establish committed state before continuing. |
| Old owner resumes after replacement            | Epoch check rejects writes; expired serving authority prevents further delivery.                   |
| Redis becomes unavailable                      | Ownership and durable recovery continue through MongoDB; optional presence may degrade.            |
| MongoDB is unavailable                         | Stop commits and durable ACKs; retain browser changes locally and show pending status.             |

A short interruption during ownership transfer is expected. Recovery latency is measured separately and never described as ordinary sub-second editing performance.

## 6. Foreground update pipeline and batching

1. The browser applies a local edit immediately and persists recovery state locally.
2. It sends a bounded Yjs V2 update with its message ID and authenticated connection identity.
3. The coordinator checks frame limits, writer permissions, editor admission, ownership, and available processing capacity.
4. A short board-local batch collects eligible updates. Preserve sender identity and original message IDs; never trust author identity supplied inside an update payload.
5. Build a staged candidate, validate content and limits, and include any required server repairs in the accepted batch.
6. Atomically check the fence and validated sequence, advance the board sequence, and append the batch to the MongoDB journal.
7. After durable commit, apply the committed result to the live document, push it to authorized recipients, and ACK every included source message. Redis notifications do not block the next foreground batch.

Initially retain the existing frame kinds and per-message ACK behavior. One merged journal update may correspond to several source ACKs and one board sequence. Replay and compaction must treat that sequence as the complete committed batch. Source metadata must remain bounded; local client pending counts clear only for the messages actually committed. Any future stable operation IDs or new protocol version require a separate compatibility plan.

Batching preserves all accepted CRDT information using the Yjs V2 merge API. An invalid contribution must not contaminate the live document or cause an innocent peer to lose unacknowledged edits. Candidate failure handling must identify/reject invalid contributors or safely retry the remaining work with bounded cost. No ACK is issued for rejected work.

Use one intentional batching budget across the path. The browser already batches approximately every 16 ms; adding an unconditional 20 ms server wait would exceed the proposed 20 ms combined allowance. Begin with immediate server dispatch when idle and coalescing of updates already queued behind a commit. Evaluate a small adaptive wait only against the combined budget. Dispatch on maximum age, bytes, or work, whichever is reached first. Gateways must not add their own serial batching windows.

This design initially allows one committing document batch per board at a time. Different boards commit concurrently within a bounded global database budget. Pipelining dependent speculative commits is deferred until crash and rollback semantics are explicitly designed.

## 7. Authorization control path

The current database-backed authorization remains active until an ordered control protocol passes correctness tests. Replacing it with a TTL cache or Redis-only invalidation is prohibited.

The target protocol uses durable, versioned control state for membership, roles, archive/delete state, guest expiry, session-family revocation, and relevant editor permissions. Persist the authority change and its notification/outbox record atomically. Consumers replay missed events and detect version gaps; Redis only wakes them up sooner.

For board-scoped changes, serialize a control barrier with document processing. Pause affected delivery, update the authoritative access version/fence, apply the change to the coordinator, disconnect or downgrade affected peers, and resume against the new version. The commit path checks the version through a transactionally conflicting control record so stale authorization cannot win a race.

Global session revocation requires a barrier across every active serving lease for that session, including multiple boards, gateways, and concurrent joins. Registration of new serving leases must check authoritative session state atomically with admission. A revocation is confirmed effective only after all relevant servers have applied it or their authority to serve has safely expired/been fenced. An unreachable server cannot be treated as having acknowledged the barrier. Persist incomplete revocations for retry and expose their pending state honestly.

Packets already emitted before the barrier cannot be recalled. The guarantee is that subsequent writes and newly emitted document data follow the effective access state. If the control version, serving lease, or event continuity cannot be established, pause affected service and revalidate against MongoDB.

This control protocol is a rollout gate, not an assumption that notifications arrive quickly. If its correctness cannot be demonstrated, retain database checks and account for their measured cost in the latency budget.

## 8. Validation and document cost

Start with full validation on staged batches. The later optimized path validates affected objects and maintains board-wide counts, sizes, references, and limits incrementally. Validate against server-derived changes, not an untrusted client declaration of which objects changed.

Incremental validation must cover hostile CRDT structure, unknown roots, pending/dependent structures, text size, conflicts, geometry, connector repairs, object count, and encoded-state limits. A small live-object change does not prove a small underlying CRDT update. Unsupported structures or invariants require a safe full-validation path; background audits cannot replace correctness checks before commit.

Keep a known-valid committed document separate from staged state. Rejected updates cannot remain in the authoritative in-memory document. Use differential, property-based, and adversarial tests against the existing full validator before allowing the incremental path to decide acceptance.

Large imports and offline recovery receive bounded processing slots and fair progress. They must not starve behind continuous live traffic. A logically atomic recovery update must not be split into independently committed fragments unless its semantics are explicitly redesigned.

## 9. Scheduling, storage capacity, and presence

Separate interactive document traffic, ephemeral presence, large recovery work, and maintenance into bounded scheduling classes. Set per-peer, per-board, and per-worker limits for bytes, CPU work, queue age, and outstanding writes. Fair scheduling across boards must prevent one canvas from consuming all capacity.

Maintain reserved capacity for interactive edits and guaranteed progress for recovery. Cursor, viewport, and temporary pointer updates may keep only the latest state at a bounded frequency. Document edits remain reliable and locally recoverable. Slow receivers receive bounded buffering and explicit recovery behavior; they cannot block fast receivers.

Checkpointing, compaction, previews, and other heavy work run in separate workers or bounded execution capacity. They still share storage resources, so database concurrency and I/O contention must be measured. Preserve the existing fenced compaction transaction and retained-log replay contracts.

Provision spare capacity before bursts. Autoscaling based on sustained CPU, queue age, and database commit latency is supplementary; it cannot erase waiting already caused by the benchmark's immediate 400-edit burst. Capacity must be measured in update bytes and validation cost as well as edits per second.

Backpressure begins before memory is exhausted. A delayed or retried edit is still timed from the original user input. Any overload-driven disconnect or rejected workload invalidates a healthy-load acceptance run even if surviving clients are fast.

## 10. Browser and deployment architecture

The browser keeps optimistic local editing and IndexedDB recovery. Apply committed remote changes to Yjs, update affected presentation objects and their dependents, and schedule drawing on animation frames. Connectors, selection bounds, minimap, and text layout need dependency-aware invalidation. Do not rebuild the entire presentation for each packet or defer a visible edit indefinitely behind continuous batching.

Deploy sync workers and MongoDB in the same region with measured network latency and sufficient database resources. Separate browser/load-generator resources from server resources for the capacity experiment. Replica members on one laptop are useful for functional tests but neither establish independent failure domains nor hosted capacity.

Run two comparisons: the unchanged local fixture for an architecture-only comparison, and a separately documented provisioned environment for the operational target. Report hardware/topology changes explicitly so improvements are not attributed entirely to code.

All local files, portable runtimes, dependencies, caches, profiles, databases, and outputs stay under `D:\SyncTeam`. Initialize PowerShell with `. .\scripts\env.ps1`. This document does not authorize external provisioning or deployment. Docker remains unused until its storage meets the workspace restriction.

## 11. Latency budget and operating envelope

| Component                                     | Planned mean allowance |
| --------------------------------------------- | ---------------------: |
| Source processing and combined batching delay |                  20 ms |
| Both client/server network legs combined      |                 100 ms |
| Server queue, authorization, and validation   |                 100 ms |
| Durable MongoDB transaction                   |                 150 ms |
| Receiving browser processing and drawing      |                 100 ms |
| Contingency                                   |                 130 ms |
| **Total design budget**                       |             **600 ms** |

These are diagnostic allocations for a target end-to-end mean. They are not measured component limits, and adding component p95 values would not establish end-to-end p95. Browser main-thread delays and all queue/retry time must appear in the accounting. The 400–600 ms range is an aspiration within the operating envelope, not a prediction derived from existing samples.

Before declaring the target supported, record hardware, process counts, database topology, network conditions, board sizes, update sizes and rates, sustained/burst duration, browser versions, and foreground/background behavior. A component missing its allocation triggers measurement and redesign or capacity adjustment; it does not justify weakening durability or omitting observations.

The measured mean must be below 700 ms and the measured p95 below 1,000 ms in each qualifying run. Also report median, p99, maximum, deadline misses, and per-sender/receiver results. No claim is made about all possible future edits or arbitrary Internet conditions.

## 12. Scaling to 100 editors on one canvas

This is a separate capacity and product milestone. The initial release preserves the four-editor limit until admission, presence, authorization, and rendering are tested at the new limit.

First test one coordinator against explicit update rates and document sizes. Connection count alone does not determine processing demand. For illustration, 100 editors producing four updates per second offer 400 updates per second; individual delivery to the other 99 editors represents 39,600 logical recipient deliveries per second before batching. This is an example workload, not a measured capacity claim.

If connections and delivery dominate, add gateways that host subsets of connections and distribute committed batches. They do not independently accept document commits. They must participate in serving leases and access revocation, and reconnect through journal/state-vector recovery after missed delivery. Redis Pub/Sub is not a durable delivery guarantee.

If document processing dominates, partition by content such as pages or stable object groups. Each partition gets a coordinator, fenced writer authority, and durable sequence. Ordinary partition edits must not pass through a mandatory board-wide merge coordinator. A small metadata coordinator manages shared structure.

Content partitioning requires a separate design for object moves, cross-partition references, multi-object atomic actions, subscriptions, checkpoint restore, local undo, and offline recovery. Partial subscriptions require independent document/subdocument boundaries; filtering arbitrary updates out of the current monolithic Y.Doc is not sufficient. If everyone edits the same object, that hotspot still needs enough processing capacity.

Splitting people into ten groups that all feed one final document writer is a delivery hierarchy, not independent document-processing capacity. Enable gateways or content partitioning only when measurements identify the corresponding bottleneck. The three-editor latency target is not automatically a 100-editor guarantee.

## 13. Observability and verification

Carry a correlation ID from source input through socket enqueue, server receipt, queue exit, authorization, validation, commit start/end, fanout, recipient receipt, and completed Konva draw. Attribute a batch's timings to its contributing edits and distinguish server queueing from database connection-pool and transaction waiting. Keep traces sampled and free of document content, tokens, and session secrets.

Use monotonic clocks for durations. Cross-machine timing needs measured clock offsets and uncertainty; do not subtract unrelated browser clocks as if they were synchronized. Run a controlled same-host comparison and report its shared-resource limitation. Verify instrumentation overhead outside the timed experiment.

Metrics include queue age/bytes by workload class, validation and commit latency, retry causes, lease renewal margin, event-loop delay, database pool waiting, background work, owner transfers, serving/control-version lag, slow receivers, and offered/sent/committed/ACKed/rendered counts. Avoid per-board IDs as unbounded monitoring labels; use sampled traces for individual-board analysis.

### Required verification matrix

| Area          | Required evidence                                                                                                                                          |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ownership     | Simultaneous claims, lease expiry, paused old owner resuming, routing-cache staleness, and all alternate writers obeying fences.                           |
| Durability    | Crash before/after commit and before/after ACK; unknown transaction result; replay and reconnect preserve all acknowledged state.                          |
| Authorization | Membership removal, viewer downgrade, board archive/delete, guest expiry, global logout across boards, concurrent joins, and lost/reordered notifications. |
| Batches       | Mixed senders, one invalid contributor, duplicate delivery, lost ACK, original pending counts, byte limits, and staged-state rollback.                     |
| Validation    | Differential equivalence with full validation, malformed/dependent CRDT structures, document limits, connector repairs, and hostile workloads.             |
| Recovery      | Offline reload/reconnect, Y.Text concurrent characters, local undo, conflict choices, and large recovery making progress alongside live edits.             |
| Compaction    | Concurrent appends/ownership transfer, stale compactor token, and checkpoint plus journal replay without gaps.                                             |
| Browser       | Actual remote scene draw and final pixels for colors, text, geometry, attached edges, and visible dependent objects.                                       |
| Capacity      | Sustained offered load, the full burst, bounded queues, fair service, and no hidden reduction in participants or throughput.                               |
| Dependencies  | Redis interruption, MongoDB interruption/election, process failure, and recovery with honest pending/error state.                                          |

For performance acceptance, run at least three independent trials per traffic level with fresh fixture state and unchanged load definitions. Each should include at least 20 complete foreground rounds and a sustained background phase of at least ten minutes. Preserve the original short-run comparison separately rather than rewriting the baseline. Include the burst and continue measuring queue recovery. Report per-trial distributions; do not hide a failing trial in a pooled mean.

Missing observations remain failures, with conservative lower bounds where useful. Disconnected clients, generator lateness, rejected attempts, and unfinished drains invalidate a capacity pass. Final pixel checks and intrusive profiling remain outside the measured phase. Fault-injection runs have their own recovery report and must not be mixed into healthy-run means or silently discarded.

Run relevant unit/integration/browser tests and the repository typecheck, lint, and builds for implementation changes. Update [implementation status](implementation.md) and [verification](verification.md) after each behavioral or validation milestone, with raw evidence and remaining limitations.

## 14. Implementation sequence and rollout

| Phase | Deliverable                                                                                                       | Exit gate                                                                                                           |
| ----- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| 0     | Stage-level tracing and an unchanged baseline rerun.                                                              | Separate revision conflicts, expired leases, CPU/validation, database wait, and browser delay.                      |
| 1     | Board-aware routing, owner leases, write fences, and failover; retain existing authorization and full validation. | Ownership races, crash recovery, and stale-writer tests pass.                                                       |
| 2     | Bounded durable batches, direct committed fanout, fair scheduling, and isolated presence/maintenance.             | Batch/ACK/replay correctness and sustained-load behavior pass.                                                      |
| 3     | Incremental validation where proven safe and dependency-aware browser updates.                                    | Differential validator and real browser regressions pass; measured costs improve.                                   |
| 4     | Durable authorization control events, serving leases, and revocation barriers.                                    | Partitioned/stale-server and global-session revocation tests pass before caching removes database checks.           |
| 5     | Provisioned capacity experiment and repeated latency acceptance.                                                  | Mean below 700 ms and p95 below 1,000 ms under the complete defined workload, with durability and stability intact. |
| 6     | Explicit 100-editor workload, revised admission, then gateways or content partitions only as required.            | Separate correctness and capacity report for 100 simultaneous editors.                                              |

Use separate feature gates for ownership, batching, validation, and authorization caching. Enable one stage at a time on selected boards and retain a measured comparison cohort.

Before switching any board to ownership mode, deploy fence-aware code to every possible writer or stop incompatible writers. Old code that ignores ownership cannot coexist safely with the new mode. Migrations must preserve existing document replay, indexes, checkpoints, and client compatibility.

Rollback first stops admission, drains or aborts pending work without false ACKs, fences the active owner, and establishes the committed revision. Roll back to a compatible fenced release; do not restore an unfenced binary while new-mode boards remain active. Permission caching can fall back to authoritative reads. Keep journal data needed by both compatible readers until migration verification is complete.

Lease durations, queue bounds, batch size limits, deployment capacity, and network assumptions must be recorded during their implementation phase, based on measured renewal/commit behavior. They are not arbitrary defaults implied by this document. Content-partition atomicity is intentionally a later design gate.

## 15. Code ownership and references

| Area                                                | Main implementation locations                                                                                   |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Coordinator, routing, admission, scheduling, fanout | `apps/sync/src/server.ts`, `apps/sync/src/index.ts`, API ticket path, `infra/nginx.conf`                        |
| Durable batches, sequence fencing, compaction       | `apps/sync/src/persistence.ts`, `packages/server/src/transactions.ts`, `packages/server/src/board-documents.ts` |
| Leases and authorization control                    | `packages/server/src/editor-leases.ts`, `packages/server/src/index.ts`, API membership/session paths            |
| Shared protocol, validation, and CRDT semantics     | `packages/shared/src`                                                                                           |
| Browser delivery, recovery, and rendering           | `apps/web/src/collaboration.ts`, `apps/web/src/Editor.tsx`, canvas presentation modules                         |
| Performance and regression evidence                 | `scripts/three-user-latency.mjs`, `scripts/report-three-user-latency.mjs`, production fixture and test suites   |

The existing React 18/Konva, Express, native ws, Yjs V2, MongoDB, and optional Redis stack is retained. New infrastructure or packages require a demonstrated need in a specific phase; none is assumed to deliver the latency improvement by itself.

Primary references: [Yjs document updates and merge semantics](https://docs.yjs.dev/api/document-updates), [MongoDB write concern](https://www.mongodb.com/docs/manual/reference/write-concern/), [Redis Pub/Sub delivery semantics](https://redis.io/docs/latest/develop/pubsub/), and [Google SRE: handling overload](https://sre.google/sre-book/handling-overload/).
