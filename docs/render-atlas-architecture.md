# Render and Atlas architecture for subsecond collaboration

Date: November 27, 2026
This earlier specification was implemented and [tested locally](render-atlas-report.md) with retained-worker validation, bounded caches and guarded adaptive batching. The [subsequent public deployment](hosted-deployment-2026-12-22.md) used fixed 250 ms collection. The original planning budgets below remain historical estimates. See the [new architecture targeting remote updates under 200 ms](real-time-collaboration.md) for proposed preview delivery, frame interpolation and the next hosted tests.

Use **one Render Free Node service, MongoDB Atlas Free, and Brevo Free over HTTPS** for the SyncTeam portfolio deployment. The frontend, API and WebSocket coordinator share the Node service. The next changes target **warm input-to-remote-visible p95 below 1,000 ms**, with a conditional planning estimate of **600–900 ms**, while keeping expected application memory around **200–260 MiB**. These are design estimates, not measured Render results.

The supported starting workload is **one active canvas, three editors, approximately 200 ordinary objects, and six aggregate position edits per second**, with separately tested drawing/text bursts. Object count alone does not bound cost: long strokes, large text, images and accumulated Yjs history also matter. The workload and byte limits must both pass the acceptance tests before this becomes a public performance claim.

This is the selected zero-budget deployment design. AWS and additional hosting platforms are outside this implementation scope. The [PRD](../SyncTeam-PRD.md) remains unchanged. The earlier [distributed redesign](sync-architecture-redesign.md) remains a separate scaling roadmap; this smaller workload does not satisfy its historical heavy-load gate.

## 1. Evidence and implementation status

| Capability or result                                                     | Status                                             |
| ------------------------------------------------------------------------ | -------------------------------------------------- |
| One Node process for static frontend, Express and native WebSockets      | Implemented in `apps/host`; locally tested         |
| One validation worker, bounded queues and shared MongoDB client          | Implemented                                        |
| Fixed 250 ms collection window and one in-flight browser edit message    | Implemented                                        |
| Majority/journaled commits before ACK; fenced ownership and compaction   | Implemented; retained by this design               |
| MongoDB image storage and HTTPS verification/reset email transport       | Implemented; external account/sender setup remains |
| Validation worker retaining a versioned board between batches            | Implemented with exact commit/generation fencing   |
| Adaptive 75–125 ms normal collection window, up to 250 ms under pressure | Implemented, opt-in; CPU/database promotion gated  |
| Memory-aware worker cache and bounded maintenance scheduling             | Implemented with prepared-state pinning            |
| Public Render deployment, Atlas measurements and subsecond acceptance    | Not completed                                      |

The [recorded local results](free-tier-results.json) establish the baseline:

| Measurement                                                           | Result                                                                          | Interpretation                                                                               |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Compact host, 200 objects, three editors, six edits/s for 180 seconds | Peak RSS 175.3 MiB; average CPU 0.075 cores; durable-ACK p95/p99 293.6/306.2 ms | 1,080 edits acknowledged and durable replay matched; no cloud CPU limit                      |
| Compact host, same rate with 500 objects                              | Peak RSS 188.2 MiB; average CPU 0.119 cores                                     | Memory fits, but CPU already exceeds a nominal 0.1-core allowance on comparable hardware     |
| Separate short local browser trial                                    | Remote-draw p95 566.4 ms; p99 633.2 ms; 240 successful observations             | Three foreground browsers plus light background traffic; not the sustained protocol workload |
| Historical heavy workload                                             | Remote-draw p95 1,565 ms; p99 2,222 ms                                          | Existing heavy-load acceptance remains unmet                                                 |

ACK latency stops when the originating browser receives confirmation of persistence. Remote-visible latency stops when another browser draws the edit. They are different metrics. Local fixtures used MongoDB 7.0.24; compatibility and timings must also be checked against Atlas's deployed version.

## 2. Deployment topology

```mermaid
flowchart TB
  B["Browsers: React 18, Konva, Yjs V2, IndexedDB"]
  subgraph R["One Render Free web service"]
    H["Node host: static frontend and Express API"]
    C["WebSocket room coordinator and bounded queues"]
    V["One validation worker with bounded board cache"]
    H --- C
    C <-->|"Versioned prepare / commit / reset"| V
  end
  M[("MongoDB Atlas Free: journal, checkpoints, accounts, images")]
  E["Brevo Free: transactional email over HTTPS"]
  B <-->|"Same-origin HTTPS and WSS"| H
  H <-->|"Authenticated application data"| M
  C <-->|"Fenced majority/journaled transactions"| M
  H --> E
```

The browser sends edits directly to the server coordinator. A human participant is never the owner responsible for forwarding everyone else's edits. One server coordinator serializes each board's durable batches; a hierarchy of browser owners would add hops and failure modes without increasing the free instance's CPU allowance.

Keep the existing shared MongoDB client and a maximum pool size of ten connections per database server; driver monitoring connections are additional. Deploy the app and database in the closest mutually available region to the intended users. The current Blueprint uses Singapore. Regional proximity is a placement requirement, not a guarantee of private networking or low database latency.

Render handles public TLS. The application serves the built frontend, API and WebSockets through one origin, preserving the existing secure cookie design. Redis, a separate gateway, a queue service, a second application host and a persistent application disk are unnecessary for this profile. Atlas is the durable store; worker memory and the Render filesystem are disposable.

## 3. Durable edit path

1. The browser changes its local Yjs document and draws immediately. IndexedDB retains local state. The UI keeps the edit pending until its durable ACK arrives.
2. At most one edit message per browser is in flight. Additional updates merge into the next message, preserving Y.Text operations and pen-point deltas. Cursor/presence messages remain separate and bounded.
3. The server admits messages into bounded room queues, checks current writer authority, and collects a short batch. Each board permits only one prepared/uncommitted batch at a time.
4. The validation worker applies the batch to its versioned staged document, derives changed objects on the server, validates it, and returns the accepted contributors and merged update.
5. The coordinator writes that exact update in the existing transaction, checking the expected revision, owner epoch/lease, board state and editor leases. The transaction must complete with majority/journaled durability.
6. The coordinator advances its committed document and worker revision, rechecks recipients, broadcasts the committed update, and ACKs accepted original message IDs. Rejected contributions receive no success ACK.
7. Receiving browsers apply the update with the remote origin and draw the changed content. Local undo continues to affect only local origins.

No successful save depends on a delayed background flush. A worker accepting an update is not a durable acknowledgement. A network failure after commit can cause a retry; replay remains idempotent and recovery reads the durable journal.

## 4. Changes that reduce latency

### 4.1 Retain a versioned document in the validation worker

Currently `processBatch` encodes the entire room document and sends it to the worker. `prepareBatch` creates a fresh Y.Doc, reconstructs the board, applies edits and destroys the candidate afterwards. Repeating this for a small change spends CPU on unchanged content.

Retain one staged document per cached room in the existing worker. Initialize it from committed state on room load, then send only incoming deltas on the normal path. Bind every request and response to `(boardId, ownerEpoch, committedSequence, workerGeneration, batchId)`. A new worker generation invalidates responses from an earlier worker. Board deletion, ownership changes, revision conflicts and reconciliation invalidate the cache.

The worker protocol must handle these states:

| State or event                    | Required behavior                                                                                                           |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Ready at committed revision       | Accept one prepare request matching that revision and epoch                                                                 |
| Prepared candidate                | Return the validated update and contributor results; do not prepare another batch for that board                            |
| Durable commit confirmed          | Promote the matching staged candidate to the returned sequence                                                              |
| Commit rejected or authority lost | Discard the candidate and reload authoritative committed state before reuse                                                 |
| Commit outcome unknown            | Reconcile with MongoDB before deciding which revision is committed; never guess success or rollback                         |
| Worker crash or stale response    | Discard the cache/response, recreate the worker, and reload committed state; retry only through the normal authority checks |

Yjs does not supply a generic transaction rollback for arbitrary received updates. Do not try to undo an invalid candidate with the user's UndoManager. Keep the coordinator's live document at committed state until persistence succeeds. If combined validation fails, discard the mutated worker state and use the existing known-valid reconstruction and contributor-isolation path, including dependency ordering. Reload the worker with the resulting committed state. This deliberately pays the reconstruction cost on exceptional paths while removing it from ordinary valid batches.

Retain full global checks, encoded document-size checks, repair validation and the existing server-derived dirty-object checks. In particular, `validateDocument` still encodes the document for its size limit; this design does **not** make all validation proportional to edit size. Any later replacement of global checks needs separate adversarial and differential evidence. Reusable permission caching is outside this change; fresh writer and recipient checks remain.

### 4.2 Adapt the collection window after reducing CPU cost

The current 250 ms window reduces validation frequency but adds visible delay. After worker reuse passes its CPU gate, start with a **100 ms** normal window, tune within **75–125 ms**, and allow the controller to return toward **250 ms** under pressure. Keep the existing batch byte/message bounds and one-message browser flow control.

Use a monotonic deadline from the first queued message; subsequent arrivals must not restart the timer indefinitely. Count time already spent waiting behind a previous commit toward the collection window. If that deadline has passed when the room becomes available, dispatch without adding another full collection delay.

The controller should sample application CPU, queue age, event-loop lag and database traffic. Initial proposed thresholds are a 0.08-core average CPU budget, a 65 command-unit/s database warning, and pressure sustained over several samples before increasing the window. Reduce it only after a longer healthy interval to avoid oscillation. Database units are an application diagnostic, not Atlas's exact throttle accounting; compare them with hosted Atlas counters before choosing final thresholds.

A growing queue is not fixed by indefinitely waiting longer. When bounded recovery/foreground queues cannot drain, apply existing backpressure, retain clients' unsaved changes and report the overload. Do not claim the latency target for a run that drops, rejects or omits its scheduled edits.

### 4.3 Bound cached state and keep maintenance off the critical path

Keep one validation worker and a small cache of active boards, with eviction of idle entries. Admit cached documents using both decoded-state observations and process RSS; encoded bytes alone underestimate Yjs memory. Never evict a prepared candidate before resolving its commit outcome. On eviction, the committed journal/checkpoint is sufficient to rebuild the cache.

Use a **300 MiB application RSS soft ceiling** as an initial guard, below the provider limit. Above it, stop admitting additional cached rooms, release idle state and defer new recovery work. If active work alone exceeds the budget, reject additional joins/recovery safely rather than repeatedly evicting and rebuilding active rooms. The expected 200–260 MiB range applies to the stated small-board workload, not every protocol-valid 16 MiB document.

Reuse the existing separate maintenance lane. Defer nonessential checkpoint work during short editing bursts, but keep bounded checkpoint age and journal growth so replay and storage cannot grow indefinitely. Never postpone ownership/editor lease renewal, session revocation or security checks. Journal pruning remains inside the fenced transactional compactor. Image cleanup must respect offline references and retained snapshots; deleting old assets merely to reclaim quota is outside this design.

### 4.4 Preserve browser rendering efficiency

Keep the existing presentation cache, changed-object invalidation and batched drawing. Presence updates must not rematerialize the full board. Measure receiver draw time separately so a faster backend does not hide a rendering bottleneck. Large-board viewport work remains a separate follow-up; no thousands-of-objects or strict 60-fps claim follows from this small-board design.

## 5. Resource and latency budgets

| Resource                                     | Measured compact baseline                    | Proposed planning budget                   | Consequence                                                                                                 |
| -------------------------------------------- | -------------------------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| Application RSS, including validation worker | 175.3 MiB peak, 200-object audit             | 200–260 MiB expected; 300 MiB soft ceiling | Spend roughly 25–85 MiB on reusable state to reduce reconstruction CPU; verify peak during reconnect/upload |
| Average application CPU                      | 0.075 cores                                  | 0.06–0.08 cores at the target workload     | Must leave headroom for auth, renewals, email and garbage collection                                        |
| Database command units                       | About 30/s                                   | Approximately 45–65/s with shorter batches | Faster batches trade database traffic for latency; validate actual Atlas accounting                         |
| Concurrent committing work                   | Two tasks across rooms; one per board        | Retain these bounds and one worker         | More threads do not create additional CPU allowance                                                         |
| Image payload storage                        | Transactional 64 MiB quota                   | Retain                                     | Accounts, boards, indexes, journal and checkpoints consume separate space                                   |
| Snapshot retention                           | Three automatic snapshots in compact profile | Retain                                     | Smaller history than the general deployment                                                                 |

Current old-generation limits are 192 MiB for the main thread and 128 MiB for the worker; encoded validation input, queued socket input and catch-up budgets are 32, 8 and 16 MiB. These are independent controls, not a total process-memory cap. Native buffers, runtime overhead, decoded documents and short-lived copies also consume RSS. Keep the existing limits initially and measure total RSS; do not simply add a large cache to the heap limits.

Shortening the collection timer alone can increase batch frequency and exceed the CPU allowance. A planning example illustrates the gate: assume the current 0.075-core workload comprises 0.015 fixed plus 0.060 batch-dependent CPU. At twice the batch frequency and half the variable cost per batch, usage becomes `0.015 + 2 × 0.060 × 0.5 = 0.075` cores. The split and frequency are assumptions, not measured stage costs. Require approximately 50–60% lower variable batch cost **or equivalent measured headroom**, and demonstrate total usage at or below 0.08 cores before promoting the shorter window.

The **600–900 ms warm p95 estimate** assumes those CPU savings, a nearby database, modest network delay, active browser tabs and no quota throttling. One allocation of the 900 ms design budget is:

| Portion of an edit's path                                              | Planning allocation |
| ---------------------------------------------------------------------- | ------------------: |
| Browser merge/in-flight wait                                           |              200 ms |
| Source-to-host and host-to-recipient network travel combined           |              160 ms |
| Server batch collection                                                |              125 ms |
| Server scheduling and validation                                       |              100 ms |
| All serial MongoDB authorization, transaction and recipient-check time |              200 ms |
| Receiving browser application and draw                                 |               65 ms |
| Remaining margin                                                       |               50 ms |
| Total                                                                  |              900 ms |

This is a budget to test, not a sum of independently measured percentiles or a statistical prediction. The one-in-flight wait can consume more than its allowance during continuous input, so measure from the original user event, not just WebSocket send. The existing compact-host estimate of 700–1,300 ms p95 remains its own estimate; the lower range depends on implementing and validating this proposal. There is no subsecond p99 commitment. Retain a conservative **1–2.5 second warm p99 planning range** until sustained hosted samples support a narrower one.

## 6. Free-tier limits and user impact

Provider documentation checked November 27, 2026:

| Service           | Relevant allowance                                                                                                                      | Design response                                                                                                                                                                                                                                                                                                                 |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Render Free       | 0.1 CPU, 512 MB RAM                                                                                                                     | One compact application process and one bounded worker. [Compute plans](https://render.com/docs/compute-plans).                                                                                                                                                                                                                 |
| Render operations | Sleeps after 15 idle minutes; wake takes about a minute; 750 running hours/workspace/month; ephemeral disk; outbound SMTP ports blocked | Warm-session target only; store durable content in Atlas and use HTTPS email. Bandwidth/build quotas and excessive service-initiated traffic can also interrupt availability. [Free service limits](https://render.com/docs/free).                                                                                              |
| Atlas Free        | 0.5 GB BSON-plus-index storage, 100 operations/s, 500 connections, 10 GB inbound and 10 GB outbound per rolling seven days              | Small pool, bounded batches and total-storage monitoring. Exceeding operation limits can impose one-second cooldowns; idle clusters pause after 30 days without connections. Free currently runs MongoDB 8.0 with three replica members. [Atlas limits](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/). |
| Brevo Free        | 300 emails/day and provider branding                                                                                                    | Use for verification/reset/invitations after sender approval. Exhaustion can delay new sign-ins requiring a code; it is independent of editing latency. [Free plan limits](https://help.brevo.com/hc/en-us/articles/208580669-FAQs-What-are-the-limits-of-the-Free-plan).                                                       |

The user-visible tradeoffs are a slow first visit after sleep, limited active collaboration capacity, possible reconnects during a single host's restart, shorter snapshot history and explicit upload/capacity errors when limits are reached. Local drawing stays immediate; teammates see committed changes after the sync delay. Pending edits remain visibly unsaved until confirmed. Offline recovery does not provide server availability during an outage.

The hoster operates one application and one managed database, but must monitor storage, operations, traffic and sender status. Retain exports/backups outside the ephemeral app filesystem. Use only free plans and available spending controls. Render documents suspension rather than bandwidth overage billing when no payment method is present; adding a payment method can change that behavior. Do not use synthetic keepalive traffic to make cold starts disappear from reports. [Render billing and availability limits](https://render.com/docs/free).

The proposed latency target does not cover cold starts, paused databases, sustained overload, failover or large offline catch-up. Measure these separately and report them alongside warm performance. Even within scope, shared-host contention may cause a failed run; a zero-dollar configuration cannot guarantee every request stays below one second.

## 7. Implementation sequence and rollback

| Step                                      | Main files                                                                                 | Exit condition                                                                                                                    |
| ----------------------------------------- | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| Instrument the baseline                   | `apps/sync/src/server.ts`, `scripts/free-tier-audit.mjs`, `scripts/three-user-latency.mjs` | Record batch frequency, stage CPU/time, cache memory, queue age, command units and browser input-to-draw before changing behavior |
| Add versioned worker reuse                | `apps/sync/src/validation-worker.ts`, `validation-pool.ts`, `validation.ts`, `server.ts`   | Differential validation and commit/abort/crash/revision tests pass; no durability or authorization regression                     |
| Add bounded cache lifecycle               | Worker pool, room lifecycle and reconciliation paths                                       | Idle eviction, worker replacement, rejected input and reconnect stay within RSS/recovery budgets                                  |
| Add adaptive collection                   | `apps/sync/src/server.ts`, `apps/host/src/profile.ts`                                      | CPU and database gates pass before normal windows fall below 250 ms                                                               |
| Validate browser delivery                 | `apps/web/src/collaboration.ts`, presentation/draw instrumentation                         | One-message flow control and original-event timing hold during continuous drawing and text editing                                |
| Run sustained local and hosted acceptance | Audit scripts, `docs/verification.md`, separate result artifacts                           | Publish scope, p95/p99, failures, resource use and provider environment                                                           |

The file groups above identify the implemented local changes. `SYNC_VALIDATION_CACHE=1` enables retained validation in the compact host; `SYNC_VALIDATION_CACHE=0` restores stateless validation. `SYNC_ADAPTIVE_BATCHING=1` opts into the measured pressure controller; the default remains the fixed `SYNC_BATCH_DELAY_MS=250` until CPU/database promotion gates pass. Cache mode requires exactly one validation worker. The original stateless path, journal format, fencing and fresh authorization remain available.

Rollback must stop/reconcile in-flight work, discard worker caches and return to stateless validation with the fixed 250 ms window. Retain the same journal format, fencing, fresh authorization and durable ACK contract. This needs no data migration. Do not roll back to an older writer that bypasses ownership fences.

## 8. Acceptance and deployment

The performance gate is **p95 below 1,000 ms from source input to remote scene draw**, with a 900 ms engineering target to leave margin. It applies only to the stated warm workload. A 100-editor board, the old 400-background-editor heavy test, and a 500-object sustained session are outside the initial free-host capacity claim.

Before enabling the new profile:

1. Run relevant validation/coordinator/durability tests, the full automated suite, typecheck, lint, build and the client-secret scan. Add focused tests for stale worker responses, invalid-contributor isolation, dependent updates, unknown commit results, crash-before/after-commit, revocation, lease loss and transactional compaction. Preserve Y.Text, local undo and offline reload coverage.
2. Compare old and new compact profiles sequentially on the same workload. Run at least three 15-minute steady trials with one 200-object board, three editors and six aggregate edits/s. Use real-browser mixed text/drag/pen trials separately and record actual offered rates, point counts and encoded document sizes. Include short bursts without silently lowering the offered workload.
3. Collect at least 10,000 receiving-browser observations across the steady trials; publish per-trial and combined percentiles, p99 uncertainty, timeouts and missing observations. A timeout is a failed observation, not a dropped sample. Confirm every accepted update is present in durable replay after drain and after a host restart.
4. Demonstrate stable queues, no omitted/rejected target-workload edits, average CPU at or below 0.08 cores, RSS below the 300 MiB soft ceiling, and database traffic with throttle headroom. Include account/email background work in the operational check. Validate memory during uploads and reconnect separately from idle RSS.
5. Once accounts exist, repeat against the actual Render Free + Atlas Free deployment using clients near the chosen region. Use synchronized clocks or a measured clock-offset method for cross-machine browser timings, and state its error. Existing scripts use local fixtures; a hosted test adapter is additional work. Local CPU accounting is not proof of the provider's CPU quota behavior.
6. Measure cold startup, database resume, restart, connectivity loss, larger-board overload and offline catch-up separately. Check error states and local recovery. These results remain visible even when warm acceptance passes.

Use the existing [deployment guide](free-tier-deployment.md#deploy-when-accounts-are-available) and [Render Blueprint](../render.yaml) for account setup, secrets and region selection. Build with `npm ci --include=dev` followed by `npm run build`, and start with `npm run start:free`. On the local Windows workspace, initialize `. .\scripts\env.ps1` first. Keep required email verification enabled and configure the sender; a successful mock mail test is not inbox delivery.

The existing Blueprint inherits the compact host defaults, including retained validation and an additional bounded password worker. Adaptive batching remains opt-in. No cloud configuration was applied during this implementation. Original measurement artifacts are preserved; current local results and remaining acceptance gates are recorded separately in [verification](verification.md).
