# Initial implementation status

The original PRD remains the source of requirements. This document distinguishes working functionality from follow-up engineering; no resume performance or coverage figures are assumed.

## Canvas geometry, labels, export, and fit repairs — November 6, 2026

- Lines now use a draggable local-coordinate node. Resize/rotation writes actual world endpoints to the shared document, including negative, horizontal, and vertical lines. Undo/redo, other clients, and reload receive the saved geometry.
- Pen resize scales the point array as well as its bounds; stroke thickness stays independent of the temporary resize scale.
- Connector labels use their stored bold/italic/alignment and the same label configuration as the exporter. Editing opens at the current connected label position rather than stale saved coordinates.
- SVG uses shared specialized-shape paths, actual connector Beziers/arrowheads, smoothed pen paths, per-drawing opacity, shadows, colors, and the canvas's measured text wrapping/alignment. Browser font metrics convert the canvas middle baseline to SVG's alphabetic baseline.
- Shared bounds account for signed endpoints, rotations, attached nodes, curve control hulls, pen geometry, and stroke width. Fit-to-content, marquee selection, and remote selection outlines use these bounds. Fit reserves room for the toolbar/properties panel and phone controls.

The requested five bug groups are repaired. See [canvas audit](canvas-feature-audit.md) and [verification](verification.md) for the current checks and remaining unimplemented features. Persistence acknowledgement, journal retention, local undo origins, and Y.Text editing were preserved; no dependencies were added.

## Three-user collaboration verification — November 6, 2026

Live collaboration now has a direct three-account browser verification record, beyond the previous two-user workflow. All three editors concurrently drew, moved objects, changed colors, edited fields on the same shape, and inserted characters into the same Y.Text label. Presence/cursors/selections, an offline participant's reload and reconnect while two others kept editing, and identical twelve-object state after all three reloaded passed. All ten scenarios passed on the built single-node app with real workspace MongoDB; application code was not changed for this check. The targeted six backend sync integration tests also passed.

This establishes the exercised local three-user workflows, not a measured latency target or a distributed/Internet deployment guarantee. See [verification details](verification.md) and the [raw three-user report](three-user-verification.json). The five canvas-tool bug groups from that checkpoint have since been repaired above; the broader production-readiness gaps remain.

## Canvas color update and feature audit — November 6, 2026

Shape/sticky fills, custom colors, independent text/label colors, and pen/line/connector colors now address the visible color channel. Sticky creation honors a chosen fill. Selecting a drawing tool clears the old selection before choosing its defaults. Phone users can open a scrolling properties panel using Style. Colors were checked in real two-user, reload, offline/reconnect, undo/redo, and viewer workflows.

That initial color-only audit found line drag/resize, pen resize, connector-label formatting, SVG fidelity, and backward-line fit bugs. Those five groups are repaired in the follow-up above. The [canvas feature audit](canvas-feature-audit.md) retains the missing-feature inventory; the phase status below does not imply completion of every PRD feature.

## Homepage and invitations

- `/` now opens a public homepage with an illustrated canvas preview and a short explanation of the product. The top-right account actions lead to `/signup`, `/signin`, or a new canvas. `/dashboard` is the signed-in workspace. The create-canvas and invite-link destinations survive the account flow; external return destinations are rejected.
- Email invitations are pending records, rather than immediate membership grants. Recipients see a top-right Invitations menu on the homepage, dashboard, and canvas, with an automatic count badge and popup. Accept opens the invited canvas; decline leaves access unchanged. Owners can see and cancel pending invitations in Share canvas.
- An invitation sent before signup is delivered when the recipient registers with the matching email. Invite access is recipient-bound, expires after seven days, and cannot be used to change an existing member's role or recover revoked access. Repeated sends do not create duplicate pending records.
- Notification delivery currently polls REST every five seconds and refreshes on focus/reconnect. It does not send email or push notifications. Secret share links remain a separate join-by-link flow; an unaddressed link cannot notify a recipient before they open it.

| PRD area                                                          | Current status                                                                                                                                                |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Phase 0: monorepo, TypeScript, dependencies, CI, Docker skeleton  | Implemented; native builds run; Docker/CI not executed on this machine                                                                                        |
| Phase 1: authentication, boards, membership, invites              | Implemented and integration tested; email-bound pending inbox invitations support acceptance, decline, cancellation, and pre-signup delivery; no mail is sent |
| Phase 2: Konva canvas, core tools, Yjs model                      | Implemented; desktop/mobile browser workflow checked; see editor limits below                                                                                 |
| Phase 3: authenticated sync, presence, persistence, offline queue | Working single-node implementation with two-browser offline/reconnect and reload verification                                                                 |
| Phase 4: flowchart library, anchors, text labels, local undo      | Implemented; geometry, detachment, and undo tested                                                                                                            |
| Phase 5: distributed hardening, compaction, history restore       | Partial: Redis fan-out/leases implemented; retained-log checkpoints implemented; distributed failure handling, pruning, restore remain                        |
| Phase 6: quality, metrics, benchmarks                             | Tests and Prometheus metrics implemented; coverage target, load reports, Grafana, and alerting remain                                                         |
| Phase 7: public deployment and demonstration                      | Not deployed; Docker recipes need validation and production hardening                                                                                         |

## Editor limits

- Pinch gestures and smart alignment guides remain to implement. Wheel/trackpad zoom, pan, space-drag, and hand-tool pan work; zoom is bounded to 10–400%.
- Text formatting is object-level size/color/bold/italic/alignment, including connector labels. Mixed formatting ranges remain.
- Multi-select move/resize/rotate uses Konva; line endpoints and pen points persist after transforms. Group/ungroup is not implemented. Copy/paste uses an internal clipboard across boards in the same browser tab, not operating-system clipboard interchange.
- Pen strokes use Ramer–Douglas–Peucker simplification on commit; streaming currently sends point-array replacements in batched Yjs updates. A point-batch representation is still needed before claiming high-throughput drawing performance.
- SVG exports shared shape/curve geometry and canvas-measured text, with opacity and styling. Exact font rasterization can still vary between SVG viewers and installed fonts; verification covers Chromium on this machine. PNG exports the viewport rather than an automatically fitted whole board. JSON export is available to retain a local copy; JSON import is not yet exposed.
- The dashboard uses illustrated covers; actual canvas thumbnails remain P1 work. Workspace grouping, images/MinIO, OAuth, email verification/reset, comments, follow mode, and auto-layout are not included.

## Backend limits and next priorities

1. Add real Redis integration tests for two nodes, simultaneous admission, lease expiry, partitions, and reconnect reconciliation. The native workflow deliberately runs one sync node when no Redis URL is configured.
2. Implement safe transactional compaction with fencing, a MongoDB replica-set deployment, bounded checkpoint retention, and restore semantics that preserve CRDT convergence.
3. Create a reproducible 100-board/400-socket load harness and publish measured p50/p95/p99 latency, server CPU/memory, and workload parameters. Add a browser rendering benchmark for 2,000 objects. No latency, FPS, capacity, or availability target has been claimed as achieved.
4. Add distributed REST/auth rate limits, stricter canvas field validation, bounded catch-up resource budgets across many connections, and larger malformed-CRDT abuse tests. Current REST limits are per process; socket bandwidth/queue limits are per connection.
5. Measure backend coverage, add more browser editor-tool tests, and run kill/crash durability tests. Journal reload is tested; a process-kill crash campaign has not been performed.
6. Validate Docker images and Compose scaling on a host with correctly scoped Docker storage. Add TLS, production MongoDB authentication/replication, dependency/image scanning, Grafana dashboards, alerts, and registry publishing before public deployment.

See `docs/verification.md` for the checks actually completed in this workspace.
