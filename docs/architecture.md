# Architecture and engineering decisions

The [Render Free collaboration design](free-tier-collaboration-design.md) targets ordinary three-person drawing below 200 ms P95 and busy sessions at or below 500 ms P95. Its opt-in path relays fresh ink separately from the durable journal and uses a shared save scheduler. The design defines the CPU and memory budgets and the workload envelope needed to qualify the profile. The [previous measured implementation](free-tier-cpu.md) exceeded both latency goals.

The [hosted deployment](hosted-deployment-2026-12-22.md) runs one compact Render Free service and Atlas Free. The [earlier architecture](render-atlas-architecture.md) introduced retained validation and a guarded adaptive controller. The deployed profile uses retained validation with fixed 250 ms collection. The [next design for remote updates under 200 ms](real-time-collaboration.md) proposes an independent preview path, frame interpolation and separate benchmarks for visible and committed edits. Its hosted performance is still to be measured.

The [sync architecture redesign](sync-architecture-redesign.md) defines the staged rollout and its acceptance gates. The coordinator provides fenced ownership, private routing, durable batches, scheduling lanes and presentation caching. The November 15 pass adds bounded validation workers, full global plus server-derived dirty-object validation, and coalesced fresh authorization reads. Ordered authorization barriers, reusable permission caching, provisioned acceptance and 100-editor admission remain separate gates. See the [current report](remaining-work-report.md) for measured evidence.

Account verification/recovery uses hashed single-use proofs and an encrypted durable email outbox. Google/GitHub authorization uses PKCE, browser-bound state, verified provider emails and explicit account linking. Production cookies remain HttpOnly/Secure/SameSite. External provider configuration is required.

New pen points are Y.Array deltas; legacy plain arrays remain supported. Inline Y.Text attributes materialize into derived text runs for canvas, clipboard and export. Image/comment offline actions use a separate per-user IndexedDB outbox; image IDs are immutable and comments use idempotent client IDs plus delete tombstones. These operations do not bypass the durable canvas journal.

## Request paths

The browser uses versioned REST for identity, board metadata, members, and invite redemption. Canvas changes travel over native WebSockets. API and sync share MongoDB and the authorization helpers in `packages/server`. The distributed entry points use separate processes; the [compact free-tier profile](free-tier-deployment.md) serves both plus the built frontend in one process with one bounded validation worker and a shared connection pool. Its 250 ms batch window and one in-flight browser edit message reduce work under a small CPU allowance while preserving the durable ACK contract.

React renders a Konva stage. The Yjs document owns all shared content; React state owns selection, tools, zoom, panels, and viewport. The browser applies edits immediately, persists them through `y-indexeddb`, and sends binary updates without waiting for a round trip.

## Board coordinators

An expiring MongoDB worker directory supplies routing hints. Rendezvous hashing spreads unclaimed boards across available workers. An active board stays on its current owner. The authoritative board record stores `syncMode`, `ownerNodeId`, `ownerEpoch`, `ownerEndpoint`, and `ownerLeaseUntil`. A claim increments the epoch atomically; hints cannot authorize writes. The private endpoint is excluded from public board responses. A non-owner ingress transparently tunnels the original WebSocket upgrade to the owner, where the one-use ticket is consumed. Redirect loops are bounded, including a restarted process at an old owner's address.

Ownership defaults to five seconds on the MongoDB clock, configurable with `SYNC_OWNER_LEASE_MS` between three and thirty seconds. Workers renew their owned boards in a bulk operation every one-fifth of that duration. Local sends also require a conservative monotonic deadline measured from request start, with a 500 ms safety allowance. Expiry stops serving and forces reconnect; append transactions additionally verify the database node, epoch and lease. Owner transfer reloads the durable checkpoint and journal before accepting writes. Crash/failover recovery is separate from healthy editing latency and can include lease expiry.

The browser's object presentation cache invalidates changed objects from server-derived Yjs events. Presence and status changes do not rematerialize every Y.Map. Shared Y.Text and undo semantics remain unchanged. Only sticky notes request blurred shadows; ordinary rectangles no longer incur unintended shadow rendering.

## Public entry and invitation inbox

`/` is a public product homepage; `/signup` and `/signin` reuse the account forms, and `/dashboard` hosts the signed-in workspace. A validated internal return destination preserves create-canvas or invite-link intent through authentication. Creating a canvas from the homepage performs a real board creation after sign-in, rather than showing an unauthenticated editor.

Targeted invitations are stored in `invitations`, separate from memberships and secret invite links. Each record binds a board and sender to a normalized recipient email, assigned editor/viewer role, expiry, and response status. A unique `(boardId, recipientEmail)` index coalesces repeated sends. Email binding supports delivery before an account exists; the inbox resolves the signed-in user's email from MongoDB rather than trusting client claims or an email query parameter.

Only owners can send, inspect outgoing, or cancel invitations. A pending invitation grants no board or WebSocket access. Only its recipient can accept or decline. Acceptance claims the invitation and idempotently inserts a membership; existing memberships retain their current role. Revoking a member also revokes that user's invitations to the board, preventing retries from restoring removed access. Expired, cancelled, declined, deleted-board, and stale-owner invitations cannot grant access. The recipient inbox excludes unavailable boards and users who already have membership.

The frontend has one user-scoped inbox provider and a top-right menu on each signed-in surface. It polls every five seconds and on browser focus and online events, suppresses overlapping fetches, and waits for older polls before refreshing after a response. Pending records survive reload and server restart. A short popup announces new invitations. Accepting opens the board and declining stays on the current page. Keyboard events in the menu stay within the menu. Configured SMTP delivers email separately.

## Shared document

`objects` is a `Y.Map<id,Y.Map>`. Each property is independently mergeable. Labels are `Y.Text`, not strings that are overwritten on every keystroke. Text input computes a minimal common-prefix/common-suffix splice, preserving concurrent character insertions.

`order` is a `Y.Array<id>`. Rendering deduplicates order entries and includes objects missing an order entry, so races in z-order do not make content disappear. A scoped Yjs UndoManager tracks local transactions; applying network updates with a different origin keeps a user's undo from reverting teammates' work.

Connectors hold node IDs and named anchors. Anchor positions are computed from current node position, size, and rotation. A normal local node deletion detaches a connector at its last calculated endpoint. If deletion and connector creation happen on disconnected replicas, dangling references render using the connector's persisted fallback geometry. Neither operation deletes the other user's connector.

## Authentication and authorization

Passwords use bcrypt cost 12. Access JWTs last 15 minutes, with issuer, audience, and algorithm checks. Refresh tokens are random, hashed at rest, rotated atomically, and grouped in revocable families. A family record prevents an insertion race from reviving a family revoked after token reuse. The client serializes refresh across tabs using Web Locks where available.

Production requires a configured HTTPS origin and secure HttpOnly SameSite cookies. Session mutations require the exact origin. Access JWTs identify a revocable refresh family, and API requests, socket upgrades, sync writes, and maintenance verify that the session remains active. Logout and refresh reuse revoke that family across replicas. REST board operations check membership and owner roles. A WebSocket ticket is issued through authenticated REST, expires after 30 seconds, and is consumed atomically at upgrade. Sockets close when their access JWT expires and reconnect renews authentication.

Every incoming sync/update checks membership. Updates require a current editor/owner role and an unarchived board. Before document broadcasts, membership is checked for receivers as well; removed members are disconnected before receiving the next edit. Idle connections are rechecked on maintenance heartbeats. Previously downloaded content cannot be remotely erased, so a revoked user's local copy is retained for export.

The four-editor limit counts distinct users. Extra tabs belonging to one user are allowed, and viewers use no editor slot. MongoDB transactions serialize admission against the board's active editor leases. Lease decisions use the database clock. A lease lasts 45 seconds and renews every 15 seconds while valid. Each node batches its renewals for a board into one atomic database operation, matching both user and client IDs. The append transaction also checks that exact client lease. A worker whose lease expired cannot save by continuing to use its old connection.

## Binary protocol

All binary frames have a one-byte kind followed by a big-endian 32-bit message ID, then payload:

| Kind          | Value | Payload                                                        |
| ------------- | ----- | -------------------------------------------------------------- |
| Vector        | 0     | Yjs encoded state vector                                       |
| Update        | 1     | Yjs V2 update                                                  |
| Ack           | 2     | Empty; message ID identifies a durable update                  |
| Chunk         | 3     | Original kind (1 byte), total size (4), byte offset (4), bytes |
| OfflineUpdate | 4     | Yjs V2 catch-up update from a client with pending local edits  |

The socket starts with server JSON `ready` and a server state vector. The client also sends its vector. Both parties compute only the missing Yjs state. The writable client sends its missing state with a message ID, and continues sending local updates in approximately 16 ms batches. Server acknowledgements clear pending counts only after the corresponding update has been journaled.

Frames are capped at 512 KiB and assembled updates or documents at 16 MiB. State vectors are capped at 128 KiB. Larger updates are split and reassembled in order. Partial streams expire after 15 seconds. Node-wide defaults bound catch-up buffers and queued socket bytes at 64 MiB each. Viewer writes are rejected before chunk allocation. Other limits bound connections, rooms, queued messages, object count, text, geometry, points, total state size, incoming bandwidth, and outgoing buffered bytes. Awareness carries cursors, viewport, selection, editing, and short-lived highlighter or laser marks in separate JSON, throttled to 20 Hz. Presence identities come from the authenticated session.

## Durability contract

For an accepted batch, the service:

1. Coalesces already queued messages without adding an unconditional batching timer, up to 32 source messages and a 512 KiB batch budget. A larger atomic recovery message runs alone.
2. Checks current MongoDB membership/session authority and fully validates staged content. If a combined candidate fails, contributors are tested separately against known-valid staged state. Invalid input never enters the live document.
3. Checks the owner fence, validated revision, unarchived state and each writer's editor lease, then allocates one sequence and inserts the merged Yjs V2 update in one majority/journaled transaction. Bounded source metadata retains original client/message IDs.
4. Applies the committed result, checks recipients against MongoDB, directly pushes the update, and ACKs every accepted original message ID. Invalid contributors receive no ACK.
5. Starts an optional Redis notification without making the next foreground batch await it.

A lost acknowledgement can cause a resend. Yjs updates remain idempotent. An acknowledged update is already committed to the journal. A restart rebuilds the document from a checkpoint and subsequent updates. Snapshot reads make loading consistent with concurrent compaction. Graceful shutdown rejects uncommitted queued work without ACKs, waits for active commits, closes peers and releases ownership. Owned checkpoints use the fenced compactor rather than an unfenced shutdown snapshot.

A compactor claims an expiring token on the board, loads a consistent durable revision, and commits a checkpoint, journal pruning, and retention under the same token in a transaction. A replaced or expired token cannot authorize pruning. Transactional sequence allocation prevents a later insertion below the checkpoint cutoff. Checkpoint retention defaults to 100 per board. Standalone development databases retain their logs. Existing deployments must stop old nontransactional writers during this protocol upgrade. Editors restore checkpoint contents through the usual undoable durable edit path.

Owned compaction also verifies the owner node, epoch and unexpired lease in its final transaction. An alternate writer cannot bypass ownership through a repair, checkpoint or restore append. Database restore clears editor and serving leases plus temporary compactor authority while retaining durable sequences and epochs.

## Offline lifecycle

An offline event closes the transport, while tools continue to edit the local Yjs document. IndexedDB retains both downloaded state and offline changes. Local pending counts survive a reload. Reconnect uses an exponential backoff with jitter, browser online events, and focus events. After a fresh membership check and ticket, the state-vector handshake uploads offline edits and downloads teammates' changes. Pending edits are cleared only by durable acknowledgement.

For an `OfflineUpdate`, the server records which live objects changed while applying the candidate update. After journaling, it sends the authorized peers an ephemeral `arrivals` message with up to 100 object IDs. The browser clears the outlines after about 2.4 seconds.

Production builds cache the static application shell in a service worker. Hashed assets are cached without varying on module-preload Origin headers; API responses, cookies, JWTs, and WebSockets are excluded. A cached identity and board metadata allow reopening an already visited board while offline. New boards and first-time sign-in still require a connection.

## Current scaling limits

MongoDB is authoritative for ownership, updates, editor admission, and rate limits. Owned boards push directly from their coordinator; normal edits no longer require Redis hints and another writer's journal replay. Legacy boards retain journal polling and revision conflict recovery. Redis remains an optional notification/presence accelerator. Configured Redis must currently connect at process startup; an interruption after connection does not prevent owned-board delivery.

Each board permits one committing batch. FIFO work scheduling across boards allows 16 interactive batches and two recovery batches per worker, with a separate single-slot maintenance lane. Presence keeps current peer state and emits at most every 50 ms outside document processing. Ownership renewals are independent of board work queues. Checkpoint work does not hold active boards' foreground queue; idle eviction waits for its checkpoint and pending joins. These are execution lanes in a Node process, not separate CPU worker threads.

The production verification fixture exercises independent API and sync processes with actual Redis and authenticated MongoDB replication. The current results and the distinction between native HTTPS tests and an Internet deployment are in [verification](verification.md). Rate-limit windows are shared in MongoDB and use the database clock.

Full validation and candidate copying remain, once per staged batch in the normal path. Large CPU-heavy recovery can still occupy the Node event loop. Incremental validation and CPU worker isolation require separate adversarial/differential evidence. Permission caching is disabled; durable versioned revocation barriers are not implemented by this rollout. The four-editor limit remains unchanged.

## Operational boundaries

Native runtime, npm cache, browser test binaries, database files, and temporary directories are scoped by `scripts/env.ps1`. No global package manager changes or database Windows services are installed. Docker recipes are provided but not executed because Docker's daemon storage must also satisfy the user's path restriction.

Prometheus discovers replicas through DNS and records rooms, sockets, accepted updates, pending messages, persistence latency, and the last completed encrypted backup. Rules cover availability, queues, slow persistence, and overdue backups. API logs carry request IDs and socket rejection logs carry board IDs. Production error serialization excludes stacks and connection details. Application request logs exclude query strings, request bodies, and session headers.

Coordinator histograms distinguish queue, authorization, encoding, validation, commit, fanout and MongoDB pool wait. Rejection counters distinguish revision conflict, expired editor authority and ownership fencing. Optional sampled traces correlate trusted client/message IDs with stage durations without document content or tokens. `SYNC_COORDINATOR=0` is for an unowned comparison cohort; boards already in ownership mode continue to require fencing. `SYNC_BATCHING=0` limits batches to one source message. Stop incompatible writers before migration and roll back only to a fence-aware release.

Reference: [Yjs document update API](https://docs.yjs.dev/api/document-updates).
