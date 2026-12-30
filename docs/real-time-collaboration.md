# SyncTeam architecture for remote canvas updates under 200 ms

**Earlier geometry-preview proposal.** The [current collaboration design](free-tier-collaboration-design.md) supersedes the forecasts, workload scope and release thresholds below. This document retains the geometry protocol, revocation and reconciliation rationale behind the current proposal.

When one person drags a rectangle, the other two should see it move in **less than 200 ms at p95** during a warm session. Send a small, temporary description of the movement immediately. In parallel, save the actual Yjs edit through the existing validated MongoDB journal. The sender clears pending changes only after the server acknowledges a durable journal commit.

The working estimate is **120–170 ms p95 for first remote visibility** on a connection like the one tested. The midpoint is about 145 ms. For the same edit to appear through the committed document, allow **180–300 ms p95** after regional placement and batching changes. The estimates need separate hosted tests. This proposal changes neither the running service nor the [original PRD](../SyncTeam-PRD.md).

| Decision            | Scope                                                                                                                                                                                                               |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Success criterion   | Strictly below 200 ms from source input to the receiving canvas drawing the requested change. Count both other browsers. A cursor, selection highlight, network receipt or save indicator cannot satisfy it.        |
| Initial workload    | One warm board, three active editors, three rectangles for baseline comparison, then 200 ordinary objects. Test one and six discrete gestures per second across the room.                                           |
| Hosting             | One Render Free process in Singapore, one Atlas Free cluster, existing HTTPS email. Target the same Singapore region for Atlas. No new paid service or always-on worker.                                            |
| Correctness         | Keep fresh authorization for durable edits and recipients, owner and editor leases, majority-journaled writes, fenced compaction, local undo, character-level Y.Text and IndexedDB recovery.                        |
| Limits of the claim | Continuous strokes, distant clients, cold starts, offline replay and large canvases have separate measurements. The [earlier scaling roadmap](sync-architecture-redesign.md) and the PRD's 150 ms goal remain open. |

**Jump to** [Architecture diagram](#2-one-connection-with-two-delivery-paths) · [Preview protocol](#3-preview-protocol-and-authorization) · [Interpolation](#4-frame-interpolation-and-rendering) · [Durable writes](#5-faster-durable-synchronization) · [Free-tier budget](#6-free-tier-operating-budget) · [Forecast](#7-latency-budget-and-forecast) · [Acceptance tests](#8-how-to-demonstrate-the-result) · [Rollout](#9-implementation-order-and-rollback)

## 1. What the deployed measurements tell us

The [hosted report](hosted-deployment-2026-12-22.md) and [sanitized results](hosted-deployment-results.json) describe release `cabc10b`. Three isolated Chromium sessions on one workstation used the public HTTPS and WSS service. Render ran in Singapore and Atlas in Mumbai. The instrument started at native pointerdown and stopped at a Konva scene draw containing the requested position.

| Existing path                                | Sample                                                           | Result                                                                                                                                  |
| -------------------------------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| One edit/s over 60 s                         | 60 gestures, 120 expected receiving draws                        | 120 observed, p50 722 ms, **p95 871 ms**, p99 1,004 ms                                                                                  |
| Six edits/s over 120 s                       | 720 gestures, 1,440 expected receiving draws                     | 930 observed. Both receivers missed the same 255 intermediate positions. The observed subset had p95 1,279 ms. The complete run failed. |
| WebSocket ping and pong                      | 80 paired probes on the QA board                                 | Median 94.2 ms, p95 **95.8 ms**                                                                                                         |
| Cursor relay from one connection to a second | Same 80 probes, two sockets in one QA session on one workstation | Median 142.1 ms, p95 **145.8 ms** with the current 50 ms server presence timer. Timing ended at message receipt.                        |

The transport figures come from a separate live diagnostic. They exclude browser gesture handling and scene drawing. The 50 ms timer explains much of the observed gap between ping and cursor receipt. There is room for a lightweight relay on that route, but no measured preview percentile yet. The prior six-edit run converged eventually. Its 20-second penalty marks each missing observation as a failure.

### Why edits take longer than cursors

1. [The browser transport](../apps/web/src/collaboration.ts) waits about 16 ms to merge local Yjs changes. The compact host allows one outstanding durable edit per connection. Later edits can merge while it waits for an ACK.
2. [The host profile](../apps/host/src/profile.ts) enables the retained validation worker and defaults to a 250 ms collection window. [The controller](../apps/sync/src/batch-controller.ts) already counts time waiting behind an earlier commit. Its existing optional adaptive mode starts at 75–125 ms and is off by default.
3. [The coordinator](../apps/sync/src/server.ts) reads writer permissions, validates, [persists the update](../apps/sync/src/persistence.ts), and checks recipients before sending. The transaction updates the board sequence, inserts the journal entry and commits. Several dependent requests cross the Singapore–Mumbai link. Image references can require extra work.
4. [The editor](../apps/web/src/Editor.tsx) applies the received change and schedules a render. A short-lived position can be superseded before it reaches the screen.

A shorter database queue helps saved edits. A preview removes the database transaction from the usual path to first visibility. The design keeps both benefits measurable.

## 2. One connection with two delivery paths

```mermaid
flowchart TD
  U["Editor A moves a shape"] --> L["Draw locally and record the Yjs change"]
  L --> P["Temporary geometry sample"]
  L --> D["Durable Yjs update queue and IndexedDB"]
  subgraph R["One Render Free Node process"]
    G["Authenticated WebSocket and room coordinator"]
    F["Check preview permissions, bounds and sequence"]
    V["Fresh writer checks and retained validation worker"]
    C["Apply committed revision and check recipients"]
    G --> F
    G --> V
  end
  P -->|Immediate| G
  D -->|One durable message in flight| G
  F -->|Temporary event| O["Editors B and C draw an overlay"]
  V --> M[("Atlas Free journal and checkpoints")]
  M -->|Majority commit confirmed| C
  C -->|Committed update and coverage| Y["Editors B and C apply Yjs and reconcile"]
  C -->|Durable ACK| A["Editor A clears covered pending edits"]
  O -.-> Y
```

Use the existing authenticated WebSocket. Keep the API, static frontend, password worker, one validation worker and MongoDB pool in the current host. A server coordinator owns the board. No browser is responsible for another user's data.

The preview handler must bypass the binary edit promise chain, the room commit queue, the client's 16 ms durable flush and both existing presence timers. Current awareness messages can wait 75 ms on the client and 50 ms on the server. Reusing that schedule would consume most of the budget before drawing. Preserve the ordinary cursor channel and its limits until separately evaluated.

Both paths still share ordered TCP transport. A large frame already in transit can block a later preview. Prioritize control and durable delivery before adding disposable traffic, bound unsent data, and pause previews during large catch-up. Measure these stalls. A second socket would add complexity and consume a connection slot per user, so it is outside the initial design.

### Example of a successful drag

| Illustrative elapsed time | What happens                                                                                                                                  |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| 0 ms                      | A starts a short move. The original pointer timestamp becomes the benchmark start.                                                            |
| 12 ms                     | A sees the local move. The client sends the first useful position without waiting for a durable slot.                                         |
| 64 ms                     | The coordinator validates the temporary event and relays it to authorized recipients.                                                         |
| 116 ms                    | B receives the sample. B's shared document still contains the earlier committed geometry.                                                     |
| 132 ms                    | B draws the requested location on the preview layer. This ends the visible measurement.                                                       |
| 245 ms                    | The committed update arrives. B applies it and removes the matching overlay in one paint. A clears pending state only on its own durable ACK. |

These times illustrate one possible event order. A commit may beat its preview. The recipient must then keep the committed result and ignore stale samples.

## 3. Preview protocol and authorization

### Wire format and compatibility

Add versioned, strictly validated JSON messages in [the shared protocol](../packages/shared/src/index.ts). Keep the existing binary frame numbers and chunk assembler unchanged. Advertise `preview-v1` in the server's ready message. The client explicitly opts in after its initial state-vector exchange and catch-up. Only opted-in peers receive the new events. A mixed-version room keeps ordinary Yjs collaboration for everyone.

| Proposed message    | Sender                                                          | Meaning                                                                                                                                                                             |
| ------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `preview`           | Editor to coordinator, then coordinator to recipients           | Interaction ID, increasing sample number, start/move/end phase, tool and bounded payload. The coordinator supplies the authenticated source, connection generation and owner epoch. |
| `covers`            | Editor to coordinator                                           | Immediately before a durable update, associate that message ID with the interaction/sample numbers actually represented in its merged Yjs payload.                                  |
| `settled`           | Coordinator to recipients                                       | After the complete committed binary update on that connection, identify the board revision and the accepted source high-water marks covered by it.                                  |
| `cancel` or `reset` | Editor for its own gesture, or coordinator for affected streams | End a gesture without success, clear a rejected stream, or invalidate an entire prior generation. Never changes the journal or pending count.                                       |

A single move sent by the editor could look like this.

```json
{
  "type": "preview",
  "v": 1,
  "gesture": 41,
  "sample": 7,
  "phase": "move",
  "tool": "translate",
  "objectId": "rect-17",
  "x": 344,
  "y": 212
}
```

Treat the example ID as illustrative. Enforce the application's real object-ID rules. Use absolute board coordinates after snapping, so losing intermediate moves cannot accumulate position error. Derive the board and user from the socket. Reject unknown fields, invalid object types, non-finite numbers, excess text/points, stale generations and replayed sample numbers. Normalize before relay. A client may only cancel or describe its own stream.

Bind coverage metadata synchronously at socket ingress before asynchronous binary handling, using the connection generation and original message ID. Freeze the map when the client freezes each outgoing Yjs batch. Keep at most one pending map per connection, cap its size, expire incomplete pairs and bind chunked updates only after reassembly. Delayed or malformed metadata may suppress a preview but must never reject an otherwise valid durable edit, acknowledge it, or authorize a different user.

A coverage claim can retire only the sender's own temporary graphics. It cannot change the authoritative object. Use the validator's accepted contributors and server-derived affected objects to filter coverage. If exact attribution is ambiguous, drop the affected overlay on conflict or let it expire. Clear coverage on reconnect. Offline recovery sends only ordinary Yjs state.

### Permission changes must stop delivery

Start with a safe fallback that coalesces fresh authorization reads for small batches of preview events, checking both senders and receivers. If that exceeds the database budget, disable the preview feature for that cohort. The low-latency forecast assumes the following in-memory authorization scheme has passed revocation tests.

1. Populate a room index from fresh membership, guest status, session family, verification state, board state and editor lease data. Key entries by socket generation. Keep explicit expiry deadlines and a permission revision. A viewer can receive authorized previews but cannot originate edits.
2. Before relay, check the live coordinator lease, board state, sender edit rights and the recipient's read rights. Recheck before flushing any queued sample. Never trust user, board or role fields from the payload.
3. Route every access-changing operation through an ordered barrier. This includes role changes, removal, archiving, deletion, logout, password reset, refresh-family revocation, guest expiry and admin actions. Freeze affected sends and purge queued samples **before** the change takes effect. Apply the mutation, advance its revision, then refresh the index or disconnect the affected sockets. Reject stale in-flight permission reads by revision.
4. Session revocation can affect multiple rooms. For the single-host profile, serialize these changes in the owning process. Enforce a database-backed exclusive serving generation for cached preview authority across rolling deployments. All permission writers must participate. Fence mutations against that generation and wait for the old sender to stop or its lease to expire before takeover. If a writer cannot coordinate, disable cached delivery across the affected scope first.
5. On an uncertain commit, expired lease, discontinuity, lost control channel or unknown authorization, stop relaying and clear the affected cache. Resume only after a fresh authoritative read. A timer alone cannot establish revocation order. Retain fresh writer and recipient checks on the durable path.

No raw Yjs payloads, arbitrary markup, image bytes, credentials or document snapshots travel through this preview protocol. Never show temporary events to a newly joined client as history. Do not log preview payloads or user text.

## 4. Frame interpolation and rendering

The receiving browser keeps a disposable, non-interactive Konva layer above the committed scene and below local selection controls. Reuse the existing viewport transform, object bounds and presentation cache. Keep this layer out of hit testing, exports, thumbnails, comments, selection state, clipboard operations, Yjs, undo history and IndexedDB. Hide a replaced object's base rendering only in the onscreen composition. Export from the underlying document, independently of visual suppression.

For each active stream, retain the last displayed pose, the latest target, its local arrival time and a small amount of timing history. Use one `requestAnimationFrame` loop per visible board. Update only affected nodes and attached connector endpoints. Coalesce all received events for the frame and perform one layer draw. Avoid an additional frame of delay from scheduling a second draw inside the animation callback. Stop the loop when no work remains.

### Interpolation rules

1. **First useful sample** — display it at the next paint. Never wait for a second sample or hold the stream in a fixed jitter buffer. A one-step move should reach its target in that paint.
2. **Continuous movement** — for each later sample, evaluate the current on-screen pose and use it as the next starting point. Blend toward the latest absolute target over about half the recent median sample interval, clamped to 8–24 ms. Use a local monotonic clock. At 60 Hz this generally takes one or two frames. Never queue an animation for every network packet.
3. **Late or discontinuous movement** — if samples have stalled for 100 ms, the tab resumes, the viewport changes discontinuously or a correction is large, draw the freshest valid pose directly. Hold the last known pose during gaps. Avoid predicting movement past the known target.
4. **End of gesture** — send the final position immediately with a reserved end-event allowance. Cancel any unfinished tween and paint that position on the next frame. Keep the final overlay until covered, cancelled or expired. A matching commit replaces it in the same draw.
5. **Latency pressure** — when frame intervals exceed 25 ms repeatedly or measured preview age approaches the budget, reduce the blend duration to zero. Freshness takes priority. Use server/client clock calibration only in tests unless a reliable offset is available at runtime.

For a move received at local time `t0`, let `a` be the displayed position, `b` the new target and `d` the chosen blend duration. For positive `d`, compute `u = clamp((now - t0) / d, 0, 1)` and draw `a + (b - a) × u`. With zero duration, draw `b` directly. For rotation, use the shortest signed angle. For example, 358° to 2° advances 4°. At 60 Hz, a 20 ms blend from x = 100 to x = 120 reaches about x = 117 after 16.7 ms, then x = 120 on the following frame.

Interpolation smooths the time between samples and can add visual lag. Measure both the first changed frame and the frame that reaches the requested endpoint. A tiny interpolated movement cannot pass the exact-position benchmark.

| Interaction                                      | Temporary representation                                                                                                                                             | Completion and conflict behavior                                                                                                                                                                                        |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Drag, resize and rotate                          | Absolute geometry, using a shared transform for a bounded selection. Redraw affected connectors from their anchors.                                                  | Prefer local manipulation of the same shape. If two remote gestures contend for it, hide the competing overlay and show the committed result until ownership of the gesture is clear.                                   |
| Freehand pen                                     | Numbered point segments with a small overlap. Append points in order and smooth only the newest segment.                                                             | Detect gaps and wait for a bounded repair sample or the committed stroke. Never draw an invented line across a missing segment. Preserve original Y.Array points.                                                       |
| Shape creation and connectors                    | Temporary outline or endpoint geometry with a provisional ID scoped to this gesture.                                                                                 | Show the real shape when its committed ID appears. On cancellation remove the outline. Never create a second persistent object.                                                                                         |
| Text                                             | Begin with the editing indicator and caret. For actual text preview, allow a short plain-text splice against an agreed base revision with safe character boundaries. | Suppress on a concurrent change, mismatch, composition in progress or unsupported formatting. Never interpolate characters. Only Y.Text determines the merged text. An indicator alone cannot count as text visibility. |
| Cursors and selections                           | Keep awareness separate. Apply the same bounded visual smoothing to cursors where useful.                                                                            | Exclude cursor motion from edit latency. Do not interpolate discrete selections.                                                                                                                                        |
| Images, deletes, permissions and history restore | Show transform outlines only for an already authorized image. Other operations use their existing durable path.                                                      | Never preview private bytes or destructive actions. Remove overlays on deletion, revocation or board revision reset.                                                                                                    |

### Reconciliation and recovery

A receiver indexes each stream by board, owner epoch, authenticated source connection and gesture. Within a generation, accept only increasing sample IDs. Track a small, bounded set of completed sequences to suppress late packets. This state is disposable.

- **A prior edit commits mid-drag.** If the overlay shows sample 12 and the commit covers sample 8, apply the committed Yjs update with the remote origin but keep sample 12 visible. The older commit must not pull the rectangle backward.
- **The final commit matches.** Apply the complete binary update before consuming its settlement record. Reveal the base node and remove its overlay atomically in the next draw. Record the committed draw independently even if the visual position did not change.
- **The committed result differs.** Resolve from Yjs. Blend a small geometry correction for at most one frame when safe. For deletion, rejection, invalid access or a large mismatch, remove the overlay immediately. A rejected edit remains unsaved for its author.
- **A preview is lost or never sent.** A committed update always renders without it. Do not gate durable delivery on preview bookkeeping. The benchmark counts the actual later draw and records which path supplied it.
- **A disconnect, abort or timeout occurs.** Remove the stream on cancellation, disconnect or authority loss. Initially expire silent motion after 750 ms and a final pending pose after 1.5 s. These are configurable design values. A late valid commit still applies. Reconnect through ticket renewal and the existing state-vector exchange. Never replay previews from disk.

For long gestures, send periodic durable Yjs progress and the final edit through the normal queue. A dropped preview must never lose a drawing. Keep the sender's local undo origins, pending counts, IndexedDB state and offline merge behavior intact.

## 5. Faster durable synchronization

### Bring Atlas closer to Render

Keep [Render in Singapore](https://render.com/docs/regions) and target [Atlas Free in Singapore](https://www.mongodb.com/docs/atlas/reference/amazon-aws/) where the account offers it. Measure the actual query, transaction and fanout times first. A shared regional name does not guarantee a private link or a specific round-trip time.

The live database contains accounts, boards and images. The [deployment record](hosted-deployment-2026-12-22.md) reports an unresolved operator TLS connection and no verified live restore. The migration sequence is therefore part of the design, not an instruction to replace the live cluster immediately.

1. Establish certificate-validated operator access with narrow, temporary IP rules. Verify a Free destination is available without upgrading. Atlas permits one Free cluster per project. If an eligible destination is unavailable, retain Mumbai and update the durable estimate from measurements. Preview work can proceed independently.
2. Rehearse an encrypted export and restore with [the backup tool](../scripts/backup.mjs) into an isolated restore database. Verify supported collections, indexes, image hashes and pins, user and membership counts, board sequence numbers, checkpoint plus journal replay and session re-enrollment. Restore strips stale serving and compactor authority. Keep all local artifacts in protected workspace storage.
3. For cutover, announce a short maintenance window, stop new writes and background jobs, drain committed batches and capture a final consistent backup. Restore, validate again, configure least-privilege access for the Render outbound ranges and switch the service's private database URI. Keep the same browser origin to preserve local recovery.
4. Before reopening writes, test startup, fresh login, three-editor sync, image retrieval, revocation and offline recovery. If validation fails, restore the old URI while the old source is still current. After new writes begin, a rollback needs reconciliation or a reverse migration. Never point clients to a stale source or operate two writable journals.

### Replace the fixed wait with bounded dispatch

Keep one committing batch per board, the retained validation worker, message and byte bounds, contributor isolation, and the shared pool. The following windows require an extension to the current controller. They are proposals, not values accepted by the existing adaptive configuration.

| Room conditions                  | Proposed durable window | Scheduling rule                                                                    |
| -------------------------------- | ----------------------: | ---------------------------------------------------------------------------------- |
| Idle room, isolated edit         |                  0–5 ms | Dispatch on the next opportunity. Avoid a compulsory collection wait.              |
| Concurrent ordinary edits        |                 5–15 ms | Collect arrivals up to the first message's deadline.                               |
| Continuous strokes or transforms |                16–33 ms | Merge overlapping updates. Flush an end event as soon as the durable slot is free. |
| Rising CPU or database pressure  |               50–100 ms | Increase gradually while monitoring queue age and individual edit outcomes.        |
| Sustained overload               |            Up to 250 ms | Return to the existing conservative policy and shed optional preview work.         |

Measure wait from the first enqueued message, including time behind the preceding commit. Preserve one in-flight durable message per browser initially. Previews can bypass that limit because they carry no save authority. The durable queue may still merge successive edits. Report those superseded positions in the original benchmark.

Use the existing pressure signals as starting points. Back off after three consecutive one-second samples over 0.08 CPU cores, 65 diagnostic database units/s, 50 ms event-loop lag or 500 ms oldest queued age. Require 15 healthy samples before reducing the window. If the oldest queue grows despite backoff, stop admitting additional work, retain local changes and surface overload. Enable database command monitoring for the trial and compare with Atlas counters. The hosted baseline had it disabled.

The durable transaction still verifies board revision, owner epoch, lease expiry, editor rights and archival state. It allocates a sequence and journals the accepted Yjs V2 update and source IDs with majority and journal write concern. Promote staged worker state only after confirmed commit. Reconcile unknown outcomes from MongoDB. Keep receiver authorization before fanout, per-message ACKs after persistence, and transactional compaction under the existing fence. Never prune solely by sequence cutoff.

## 6. Free-tier operating budget

| Resource                                                                            | Current evidence or provider limit                                                                                                                                             | Proposed operating target                                                                                                                                                                                                                          |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Render Free compute](https://render.com/docs/compute-plans)                        | 0.1 CPU and 512 MB RAM. Hosted six-edit run averaged 0.0458 cores with 160.5 MiB peak sampled RSS while missing targets.                                                       | Forecast 0.055–0.085 cores and 180–230 MiB RSS. Aim for at most 0.08 cores sustained and keep the 300 MiB RSS soft guard. The high end of the forecast would trigger backoff.                                                                      |
| [Render availability](https://render.com/docs/free)                                 | 750 running hours shared by the workspace each month. After 15 idle minutes, wake-up can take about a minute. Filesystem is ephemeral.                                         | One process, no keepalive workaround. Measure first visit and first edit separately. Persist data in Atlas.                                                                                                                                        |
| [Render outbound traffic](https://render.com/docs/outbound-bandwidth)               | Hobby currently includes 5 GB/month across the workspace. Public WebSocket responses and outbound database traffic consume bandwidth.                                          | Check the actual workspace allowance and total egress. Budget previews separately and reduce them before exhausting the allowance.                                                                                                                 |
| [Atlas Free](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/) | 100 operations/s, 500 connections, 0.5 GB of uncompressed BSON and indexes, 10 GB each direction per rolling seven days. Throttling can pause requests for a second or longer. | Estimate 35–65 application command units/s. These differ from Atlas's operation accounting. Keep the pool limit of ten per server plus monitoring connections, 64 MiB image payload quota and three automatic snapshots. Track total logical size. |
| Application admission                                                               | Four editors per board, four resident rooms, sixteen sockets per process.                                                                                                      | Start with three editors in one room. Admission caps are resource safeguards. Additional viewers multiply outgoing traffic.                                                                                                                        |

The estimates assume occasional demonstration use and a warm small canvas. The earlier [local acceptance trials](render-atlas-report.md) exceeded the CPU target on a different workload. Faster commits can consume that headroom again. Browser rendering uses client memory and GPU time, which the server RSS excludes.

### Bound traffic before adding more connections

Start with one active gesture per sender, up to 20 ordinary geometry samples/s and a 2 KiB hard cap per preview message. Give begin, end and cancellation a separate bounded allowance. Keep one unsent latest pose per stream. Pen data uses short numbered segments with a bounded point tail. Permit at most 32 active overlay entries per board and a 256 KiB serialized preview budget per room. Larger selections, long text or excess segments fall back to durable delivery.

At three moving editors, 20 samples/s each, two recipients and an assumed 200-byte relayed payload, the outgoing preview load is:

```text
3 × 20 × 2 × 200 bytes = 24,000 bytes/s
24,000 × 3,600 = 86.4 MB per active hour
10 active hours = 864 MB of preview payload alone
```

This is an illustrative sustained-motion case. It excludes TLS and framing, static assets, cursor traffic, database communication, images and durable messages. Measure actual bytes per message and active minutes. Typical messages should be much smaller than the 2 KiB safety limit. Coalesce cursor data with a movement sample where compatible and avoid sending the same geometry twice.

If a recipient's socket already buffers 64 KiB, stop adding new disposable samples and discard stale geometry. Resume below 16 KiB. Under persistent pressure reduce the rate from 20 to 10 samples/s, then disable previews for that recipient. Maintain the existing durable slow-client handling. A missed required final position still fails the test. Check workspace usage at 70% and 85% of the monthly allowance and disable optional traffic before overrun. A payment method can permit overage billing. Without one, Render may suspend services or builds when quotas run out.

## 7. Latency budget and forecast

The live 95.8 ms WebSocket p95 is a useful proxy for the combined trip to the coordinator and back to a nearby second client. It is already a round trip. Do not count it twice or subtract it from an unrelated percentile to claim a measured speedup.

| First useful remote frame                    | Planning allowance |
| -------------------------------------------- | -----------------: |
| Source gesture processing and local capture  |            5–15 ms |
| First useful preview dispatch                |            0–10 ms |
| Network across both legs                     |          90–110 ms |
| In-memory permission and payload checks      |             2–8 ms |
| Relay scheduling                             |             1–5 ms |
| Receiving browser application and first draw |            8–22 ms |
| Variability allowance                        |           10–20 ms |
| **Illustrative total**                       |     **116–190 ms** |

These are engineering allocations. Adding them does not calculate a statistical percentile. They presume warm sockets, nearby clients, an available event loop and a working authorization barrier. The first and last samples bypass interpolation. During continuous motion, a 20 Hz sender can wait nearly 50 ms for its next sample and a blend can add another 24 ms plus frame alignment. This is why the continuous-motion forecast is wider.

| Proposed measurement                                                      | Estimated warm p95 | Estimated warm p99 |
| ------------------------------------------------------------------------- | -----------------: | -----------------: |
| First visible change, three editors at one discrete edit/s                |         120–160 ms |         170–240 ms |
| First visible change, three editors at six discrete edits/s               |         135–185 ms |         190–280 ms |
| Continuous drawing or dragging under pressure                             |         160–240 ms |         250–400 ms |
| Large board around 2,000 objects                                          |         180–300 ms |         300–500 ms |
| Committed remote scene draw after regional placement and batching changes |         180–300 ms |         To measure |
| Original sender's durable ACK after those changes                         |         170–300 ms |         To measure |

Use **150 ms** as the internal first-visibility target for tuning. Treat **200 ms** as a strict upper threshold for the measured p95 in the specified workload. The heavy and large-board ranges cross that threshold. The p99 figures are low-confidence planning guesses. Network distance alone can consume most of the budget. An unavailable same-region database, repeated permission fallbacks or a congested socket require a revised forecast.

## 8. How to demonstrate the result

### Record three independent outcomes for every gesture

| Metric                                | Start and stop                                                                                                            | What counts                                                                                                           |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| First remote visibility               | Original sender input to the first receiving Konva draw with the actual changed geometry, new ink or new text             | Measure each receiver separately, including fallback draws. Identify the path that produced the frame.                |
| Exact target and committed visibility | Same start to the first draw showing the requested endpoint, then separately to the corresponding committed-document draw | Record both times. A partially interpolated move, cursor update or hidden node cannot satisfy the exact-target check. |
| Durable ACK                           | Same source input to the ACK covering that edit                                                                           | Include browser waiting, merges and server time. Keep send-to-ACK as a secondary diagnostic. A preview has no ACK.    |

Adapt [the browser latency harness](../scripts/render-atlas-latency.mjs). Its existing probe looks at the first Konva layer. A preview on another layer would be invisible to it, while a hidden base node could produce a false success. Instrument both real draw callbacks, verify visible geometry in the composed viewport, and spot-check presented frames against screenshots in a separate untimed pass. A scene draw is the browser timing boundary. Physical display scanout remains outside this measurement.

Use an opaque per-gesture identifier and per-sample sequence to match each original input to both receivers, its durable batch and ACK. Keep the original pointerdown timing for short benchmark moves. Also log first position-changing input and pointerup for longer gestures. For continuous streams, measure sample age at draw, time between rendered frames, endpoint delay from release, stale samples, corrections and superseded samples. Never count interpolated frames as new network observations.

### Hosted acceptance plan

1. **Repeat the baseline.** Fix the deployed commit, browser version, region, board seed, device, viewport and network. Warm the session for 15 seconds and report that interval separately. Repeat the original 60-second and 120-second trials before enabling features. Record ping, connection changes and clock calibration alongside each run.
2. **Isolate the changes.** Compare the current path, same-region database, revised durable batching, previews without smoothing and previews with smoothing. Alternate compatible feature configurations on the same deployment. Report any changes in routing or load that prevent a controlled comparison.
3. **Run the release workload.** For each rate, run three 15-minute trials on the 200-object board with all three editors active. At six edits/s this yields 5,400 source gestures and 10,800 expected receiving observations per trial. At one edit/s it yields 900 gestures and 1,800 observations. Keep the original three-rectangle tests for comparison. Repeat on separate devices and report them as a distinct cohort.
4. **Test actual tools.** Run curved pen strokes, simultaneous text editing, transform bursts, same-object conflicts, a 2,000-object board, a slow receiver, image upload, session renewal, background tabs and recovery after sleep. Separate steady, continuous and failure tests. Record actual offered rate and generator lateness. An overloaded generator invalidates the run.
5. **Protect correctness.** Inject stale and reordered coverage, duplicate samples, rejected updates, permission loss during a gesture, server and worker restarts, unknown commit outcomes and disconnection before ACK. Require no unauthorized preview delivery, no phantom objects, no early save indication and identical durable replay after drain and restart. Verify local undo, concurrent Y.Text and IndexedDB reload.
6. **Publish the distributions.** Report per-run and pooled p50, p95, p99, sample counts, misses and worst receiver. Use nearest-rank percentiles over the full scheduled population. Keep the prior 20-second penalty for missed discrete targets and report the failure count separately. Record reconnects, revisions, drops and committed-only fallback rates. Estimate uncertainty with time-block resampling and report clock-offset error or drift for separate devices.

**Pass the warm three-editor target only when every required run and receiver has p95 below 200 ms for both first visibility and the exact discrete endpoint**, with zero missing required targets and no dropped editors. Check the threshold with timing uncertainty included. For the original committed-only metric, keep reporting exact positions that were merged or never drawn. A preview success cannot repair a missing committed observation.

Also require bounded queues, no quota throttling, average application CPU at or below 0.08 cores, sampled RSS below 300 MiB and measured traffic consistent with the free allowance. If the target fails, report the passing workload and the limiting stage. A future CV claim should name the metric, user count, workload and hosting tier. Compare 871 ms to a new committed-only result only under matching conditions.

### Observability

Extend the existing protected metrics with preview dispatch and relay time, sender coalescing, receiver frame delay, interpolation time, cancellation reason, stale drops, permission fallback count, socket backlog, cache size, outgoing bytes, and commit-to-reconciliation time. Record aggregate histograms with bounded labels. Keep message IDs in short-lived sampled traces only. Do not put board IDs, user text, coordinates or credentials in metrics labels. Compare Render usage with Atlas network, logical size and operation charts during each trial.

## 9. Implementation order and rollback

| Phase                                     | Main implementation area                                                                                                                                                                              | Evidence needed to advance                                                                          |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| 1. Establish the baseline                 | Hosted harness, protected metrics, [browser transport](../apps/web/src/collaboration.ts)                                                                                                              | Reproducible per-stage timings, exact-target matching and current resource use                      |
| 2. Reduce persistence delay               | [Deployment guide](render-brevo-deployment.md), [backup and restore](../scripts/backup.mjs), [batch controller](../apps/sync/src/batch-controller.ts)                                                 | Verified recovery and independently measured database and timer effects                             |
| 3. Protect preview delivery               | [Authorization](../apps/sync/src/authorization.ts), [ownership](../apps/sync/src/ownership.ts), [account routes](../apps/api/src/account-auth.ts), [board and session routes](../apps/api/src/app.ts) | Every permission writer audited, revocation and overlapping deployment tests pass                   |
| 4. Ship geometry previews behind a switch | [Shared schema](../packages/shared/src/index.ts), [coordinator](../apps/sync/src/server.ts), browser transport and [editor](../apps/web/src/Editor.tsx)                                               | Drag and resize reach both recipients, with correct settlement, fallback and mixed-version behavior |
| 5. Add interpolation and other tools      | Editor overlay, cached presentation objects, text and pen handlers                                                                                                                                    | Smoother movement without an endpoint regression. Each tool passes its own fidelity tests.          |
| 6. Promote the measured profile           | [Host defaults](../apps/host/src/profile.ts), [Render Blueprint](../render.yaml), hosted report                                                                                                       | Both speed and free-tier gates pass, with raw results preserved and limitations published           |

Introduce independently controlled switches for preview relay, cached authorization, interpolation and shorter durable windows. These switches are proposed. Deploy server support before enabling browser transmission. During evaluation, a browser with an older cached application shell must continue to edit normally.

For visual instability, disable blending first. For permission uncertainty or protocol errors, stop relay, invalidate pending streams and clear overlays immediately. Preserve local unsaved work and continue the existing authorized durable path. For resource pressure, restore the fixed 250 ms compact profile and one in-flight durable message. No preview state needs database migration. Regional rollback follows the separate cutover procedure in section 5.

The first implementation milestone is a three-editor rectangle drag that meets the hosted exact-position threshold, preserves durable correctness, and survives revocation and restart. Expand the performance claim only as each additional interaction passes.
