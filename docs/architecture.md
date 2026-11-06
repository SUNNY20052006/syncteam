# Architecture and engineering decisions

## Request paths

The browser uses versioned REST for identity, board metadata, members, and invite redemption. Canvas changes travel over a separate native WebSocket service. API and sync share MongoDB and the authorization helpers in `packages/server`; they remain separate processes.

React renders a Konva stage. The Yjs document owns all shared content; React state owns selection, tools, zoom, panels, and viewport. The browser applies edits immediately, persists them through `y-indexeddb`, and sends binary updates without waiting for a round trip.

## Public entry and invitation inbox

`/` is a public product homepage; `/signup` and `/signin` reuse the account forms, and `/dashboard` hosts the signed-in workspace. A validated internal return destination preserves create-canvas or invite-link intent through authentication. Creating a canvas from the homepage performs a real board creation after sign-in, rather than showing an unauthenticated editor.

Targeted invitations are stored in `invitations`, separate from memberships and secret invite links. Each record binds a board and sender to a normalized recipient email, assigned editor/viewer role, expiry, and response status. A unique `(boardId, recipientEmail)` index coalesces repeated sends. Email binding supports delivery before an account exists; the inbox resolves the signed-in user's email from MongoDB rather than trusting client claims or an email query parameter.

Only owners can send, inspect outgoing, or cancel invitations. A pending invitation grants no board or WebSocket access. Only its recipient can accept or decline. Acceptance claims the invitation and idempotently inserts a membership; existing memberships retain their current role. Revoking a member also revokes that user's invitations to the board, preventing retries from restoring removed access. Expired, cancelled, declined, deleted-board, and stale-owner invitations cannot grant access. The recipient inbox excludes unavailable boards and users who already have membership.

The frontend has one user-scoped inbox provider and a top-right menu on each signed-in surface. It polls every five seconds and on browser focus/online events, suppresses overlapping fetches, and waits for older polls before refreshing after a response. Pending records survive reload and server restart. A short popup announces newly received invitations; accepting navigates to the board, declining stays on the current page, and keyboard events in the menu do not trigger canvas edit shortcuts. This is REST polling, not a measured sub-second notification channel; no mail transport is installed.

## Shared document

`objects` is a `Y.Map<id,Y.Map>`. Each property is independently mergeable. Labels are `Y.Text`, not strings that are overwritten on every keystroke. Text input computes a minimal common-prefix/common-suffix splice, preserving concurrent character insertions.

`order` is a `Y.Array<id>`. Rendering deduplicates order entries and includes objects missing an order entry, so races in z-order do not make content disappear. A scoped Yjs UndoManager tracks local transactions; applying network updates with a different origin keeps a user's undo from reverting teammates' work.

Connectors hold node IDs and named anchors. Anchor positions are computed from current node position, size, and rotation. A normal local node deletion detaches a connector at its last calculated endpoint. If deletion and connector creation happen on disconnected replicas, dangling references render using the connector's persisted fallback geometry. Neither operation deletes the other user's connector.

## Authentication and authorization

Passwords use bcrypt cost 12. Access JWTs last 15 minutes, with issuer, audience, and algorithm checks. Refresh tokens are random, hashed at rest, rotated atomically, and grouped in revocable families. A family record prevents an insertion race from reviving a family revoked after token reuse. The client serializes refresh across tabs using Web Locks where available.

Refresh and logout require an exact allowed Origin, in addition to sameSite/httpOnly cookies. REST board reads and writes check membership, and owner-only operations cannot be performed by editors. A WebSocket ticket is issued through authenticated REST, expires after 30 seconds, and is consumed atomically at upgrade. Long-lived sockets are closed when their access JWT expires so reconnect must renew authentication.

Every incoming sync/update checks membership. Updates require a current editor/owner role and an unarchived board. Before document broadcasts, membership is checked for receivers as well; removed members are disconnected before receiving the next edit. Idle connections are rechecked on maintenance heartbeats. Previously downloaded content cannot be remotely erased, so a revoked user's local copy is retained for export.

The four-editor limit counts **unique users**, not tabs. Viewers do not consume slots. Local admission reservations close a simultaneous-upgrade race. Redis Lua leases implement the corresponding distributed reservation, with heartbeats and expiry.

## Binary protocol

All binary frames have a one-byte kind followed by a big-endian 32-bit message ID, then payload:

| Kind   | Value | Payload                                                        |
| ------ | ----- | -------------------------------------------------------------- |
| Vector | 0     | Yjs encoded state vector                                       |
| Update | 1     | Yjs V2 update                                                  |
| Ack    | 2     | Empty; message ID identifies a durable update                  |
| Chunk  | 3     | Original kind (1 byte), total size (4), byte offset (4), bytes |

The socket starts with server JSON `ready` and a server state vector. The client also sends its vector. Both parties compute only the missing Yjs state. The writable client sends its missing state with a message ID, and continues sending local updates in approximately 16 ms batches. Server acknowledgements clear pending counts only after the corresponding update has been journaled.

Frames are capped at 512 KiB; assembled updates/documents at 16 MiB. Larger updates are split and reassembled in order. Partial streams are connection-local and released on disconnect. Limits bound queued messages, object count, text, geometry, points, total state size, incoming bandwidth, and outgoing buffered bytes. Awareness is separate JSON, throttled to 20 Hz and dropped/coalesced when too frequent. Presence identities are derived from authentication, never from untrusted display names in messages.

## Durability contract

For an accepted update, the service:

1. Builds a candidate document and validates its resulting content.
2. Allocates a sequence number on the board.
3. Appends the binary update to MongoDB with majority acknowledgement and journaling.
4. Applies it to the room, broadcasts to authorized peers, and acknowledges the sender.
5. Publishes it on Redis when configured.

A lost acknowledgement can cause a resend, which is harmless because Yjs updates are idempotent. An acknowledged update is already in the journal. A restart rebuilds the document from a checkpoint plus its retained updates. Graceful shutdown waits for queued writes and records checkpoints before closing MongoDB.

**Compaction is deliberately incomplete.** Checkpoints are currently non-destructive. Sequence allocation and log insertion can arrive out of order on different nodes; pruning everything through a snapshot's largest sequence could discard a late update. Until compaction uses a fenced lease and MongoDB transaction, the service replays the full retained log and never prunes acknowledged updates. This trades storage and load time for a clear no-silent-loss guarantee. Periodic checkpoints are listed through the API; restore is not implemented.

## Offline lifecycle

An offline event closes the transport, while tools continue to edit the local Yjs document. IndexedDB retains both downloaded state and offline changes. Local pending counts survive a reload. Reconnect uses an exponential backoff with jitter, browser online events, and focus events. After a fresh membership check and ticket, the state-vector handshake uploads offline edits and downloads teammates' changes. Pending edits are cleared only by durable acknowledgement.

Production builds cache the static application shell in a service worker. Hashed assets are cached without varying on module-preload Origin headers; API responses, cookies, JWTs, and WebSockets are excluded. A cached identity and board metadata allow reopening an already visited board while offline. New boards and first-time sign-in still require a connection.

## Current scaling limits

Redis carries cross-node updates and ephemeral presence; update persistence remains MongoDB. Room creation buffers pub/sub delivery through the room-loading promise, avoiding a lost-event race while reconstructing a document. Editor admission uses atomic distributed leases when Redis is enabled.

The distributed path still needs a real Redis integration suite, partition/reconnect reconciliation, failure injection, and a load test. Pub/sub alone is not a durable message broker: a disconnected node may miss publications until its room is rebuilt. Do not claim horizontal availability or a tested multi-node capacity from this implementation yet. Rate limits for REST currently use per-process memory, not a distributed Redis store.

Full candidate validation currently copies and checks the document for each accepted update. That is straightforward and defensible for an initial small-team prototype, but should be benchmarked before optimization or capacity claims. A future design can validate affected fields and bound untrusted CRDT structures without repeatedly walking an entire large board.

## Operational boundaries

Native runtime, npm cache, browser test binaries, database files, and temporary directories are scoped by `scripts/env.ps1`. No global package manager changes or database Windows services are installed. Docker recipes are provided but not executed because Docker's daemon storage must also satisfy the user's path restriction.

Prometheus metrics include rooms, sockets, accepted updates, pending messages, and persistence-to-broadcast latency. API logs carry request IDs; socket rejection logs carry board IDs. Request bodies, authorization headers, cookies, and response session headers are not logged.

Reference: [Yjs document update API](https://docs.yjs.dev/api/document-updates).
