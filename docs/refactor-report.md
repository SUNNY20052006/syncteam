# Code simplification and regression report

Verified November 29, 2026. This pass reduces duplication and repeated computation while preserving the implemented product. It does not establish that every remaining line is indispensable or that the code is globally optimal. Removing validation, recovery, authorization or durability checks would give a misleading line-count improvement.

## What changed

- API routes share one async error wrapper and one ordinary-account credential schema. Existing validation rules, error messages and the stronger administrator password policy remain intact. Member-role lookup uses a per-request map.
- Canvas kinds and rectangle unions have one shared definition. Object materialization avoids converting the same Y.Text twice; document reads retain display order, orphaned objects and rich character formatting without intermediate combined arrays.
- Selection uses sets/maps and materializes only the completed drawing rather than reading the entire document. Pen bounds are calculated in one pass. Group arrangement appends to existing groups instead of repeatedly copying their arrays.
- Automatic layout processes dependency layers through adjacency sets instead of repeatedly scanning all remaining nodes. Layer order and deterministic cycle breaking match the previous implementation.
- SVG export builds one endpoint lookup and reuses label geometry. Canvas connector rendering depends on its actual endpoint objects, so an unrelated edit does not invalidate every connector. Font styling is shared by rendered labels and export.
- Fifteen repeated label/input fields and eleven error notices use small shared React components that preserve their HTML and accessibility attributes. Image-reference extraction and membership checks are shared.

The audit also checked unused locals/imports, normalized duplicate function bodies, and exact duplicate CSS declarations. Styles were retained where no safe redundancy was identified. No dependencies were added.

## Size

| Measurement                                  |    Before |     After |    Change |
| -------------------------------------------- | --------: | --------: | --------: |
| Production TypeScript/TSX lines              |    15,411 |    15,365 |  46 fewer |
| Production TypeScript/TSX bytes              |   542,897 |   542,914 |   17 more |
| Built JavaScript bytes                       | 1,247,039 | 1,246,379 | 660 fewer |
| Sum of individually gzipped JavaScript files |   428,163 |   428,394 |  231 more |
| Built CSS bytes                              |    53,097 |    53,097 | Unchanged |

Source counts include comments, blank lines and all three new helper files under `apps/*/src` and `packages/*/src`; they exclude tests, scripts, CSS and generated files. Download size is effectively unchanged. The useful improvement is less duplicated logic and less repeated work, rather than minified source.

## Measured operations

The preserved pre-refactor source and final source ran seven interleaved rounds on the same workstation. These are median operation times using deterministic text measurements, with output equality checked every round. Other SyncTeam test jobs had finished before timing began. They measure these individual operations, not complete browser interactions or hosted capacity.

| Operation                                                 |    Before |    After | Observed speedup |
| --------------------------------------------------------- | --------: | -------: | ---------------: |
| Automatic layout of a 1,000-node chain                    |  28.07 ms |  3.08 ms |            9.10× |
| SVG export: 1,500 nodes and 3,000 labelled attached edges | 195.01 ms | 40.85 ms |            4.77× |
| Arrange 9,000 objects in three groups                     |  79.50 ms | 13.04 ms |            6.10× |
| Read a document with 2,000 text objects                   |  11.54 ms |  9.07 ms |            1.27× |

The SVG fixture's endpoint array searches fell from 12,000 to zero. The separate differential audit passed **7,850 before/after comparisons and validations**: 100 mutation rounds covering all sixteen shape kinds, rotations, rich Unicode labels, geometry, selection arrangement and validation, plus 250 varied directed/cyclic layout graphs. SVG output was byte-identical in every mutation round. Permanent regression cases also cover stale/duplicate display ordering, orphaned objects, rich Unicode text, deterministic cycle breaking and a long dependency chain.

## Collaboration and recovery

The final fixed-250-ms default check used three native browser editors, 200 objects and six aggregate edits/second for 60 seconds. All **360 edits / 720 receiving draws** completed with **zero missing draws**; durable replay and hard restart recovery passed. Pointerdown-to-receiving-scene latency was **310.2 ms mean, 309.2 ms median, 431.1 ms p95, 455.8 ms p99 and 479.2 ms maximum**. Estimated clock uncertainty was 1.57 ms. The earlier matching short check had p95 439.1 ms; these sequential checks at different times do not establish a causal whole-site speedup or replace the earlier sustained trials.

Sampled application RSS peaked at 135.1 MiB and database diagnostics were 38.55 command-units/second. Average application CPU was **0.214 cores**, still above the 0.08-core acceptance budget. The latency, completeness, memory and database gates passed; the CPU gate failed. This cleanup does not establish lower server CPU consumption or public crowd capacity.

A separate dense three-user pass offered 1,440 native pointer moves, including 360 pen moves, and 1,152 concurrent Y.Text characters. All ten collaboration scenarios passed. Each of three curved strokes retained 42 points after simplification, and all three saved-state hashes matched after offline merge/reload. A ten-second protocol phase acknowledged all 60 offered edits and matched durable MongoDB replay after drain. A 1,000×1,000 PNG of 4,002,288 bytes was retrieved byte-for-byte after a hard host restart, and all three editors reconnected. Sampled upload/restart peaks were 155.0/167.5 MiB; these are observations, not hard memory guarantees.

## Functional regression coverage

The complete automated check passed 125 tests across 15 files, TypeScript, ESLint, all workspace production builds and the client-secret scan. A focused rerun of all fifteen geometry/canvas-validation tests also passed. The final production-mode HTTPS browser pass completed all thirteen suites and 124 scenarios with zero failed suites.

| Suite                | Scenarios | Verified behavior                                                                                                                  |
| -------------------- | --------: | ---------------------------------------------------------------------------------------------------------------------------------- |
| Follow-up canvas     |         8 | Cross-tab/native clipboard, rich text, alignment, PNG, camera caching, offline images/comments and deletion replay                 |
| P2                   |         9 | Workspaces, guest/viewer access, auto-layout, highlights/laser, minimap/follow, comments, PDF/JSON and board management            |
| General smoke        |         8 | Signup, invitations, presence, live edits, offline shell/recovery, reconnect, durable reload, revocation and mobile layout         |
| Homepage/invitations |         4 | Public entry, account/create destinations, pre-signup invitations, notifications, acceptance, decline and cancellation             |
| Admin                |         5 | Initial enrollment, device-bound login, invited admins, online counts and collaborative-user counts                                |
| Three users          |        10 | Concurrent drawing, colors, dragging, same-object fields, Y.Text, cursors/selections, offline merge and saved reload               |
| P0                   |         7 | Arrow transforms, culling, touch/pinch, live role changes, conflict resolution and cached-access boundaries                        |
| P1 canvas            |         5 | Toolbar visibility, groups, guides, editing indicators, checkpoint preview/restore and undo                                        |
| Tools                |         8 | Grid/snapping, every flowchart icon, text over shapes, attached arrows/lines, endpoint edits and touch connections                 |
| Canvas fixes         |         7 | Line transforms, pen scaling, connector formatting, SVG geometry/labels/opacity/wrapping and fit                                   |
| Canvas assets        |         6 | Edge routes, thumbnails, image placement, cross-board image copies, transparency and offline connector cleanup                     |
| Primary canvas audit |        37 | Colors, shape drawing, transforms, erasing, text, clipboard, undo/redo, exports, sync, offline recovery and permissions            |
| Canvas edge audit    |        10 | Drawing defaults, multi-resize/rotation, larger text, line endpoints, fit, arrow labels, cross-board paste, viewer access and help |

The account refactor passed twelve browser checks covering signup and unverified sign-in gates, code entry, resend, verification, automatic sign-in, secure cookies, reset, session revocation and replay rejection through isolated TLS SMTP. Chromium, Firefox and WebKit each passed six checks covering account entry, drawing, text over shapes, undo/redo, reload and SVG export. These checks ran after the account/form changes; only the independent auto-layout algorithm changed subsequently. All 39 changed code/test/script files passed formatting checks; changed JavaScript test scripts passed syntax checks. Desktop canvas and mobile homepage screenshots were inspected.

## Evidence and limits

All project files, baseline snapshots, runtime dependencies, browser profiles, test databases and temporary artifacts remain inside `D:\SyncTeam`. The PRD, provider credentials and deployment configuration were preserved. No deployment was performed.

An overnight interrupted browser run is retained under `.cache/refactor-audit/final-https`: admin navigation timed out after an approximately eight-hour execution gap, and the subsequent MongoDB fixture missed its startup timeout. It is not counted as a successful run. A fresh complete rerun uses `.cache/refactor-audit/verified-https`. An intermediate microbenchmark collected alongside browser activity is also retained and excluded from performance claims.

These are local production-mode HTTPS tests with real workspace MongoDB and isolated mail fixtures. They do not verify public Internet behavior, actual inbox delivery, OAuth provider setup, physical devices or arbitrary user/board counts. The earlier compact-host CPU budget and large-board capacity limitations remain open. Test coverage reduces regression risk; it cannot prove every possible input or component state.

The [machine-readable results](refactor-results.json) include source/bundle sizes, all browser scenario names, raw seven-round operation timings, recovery evidence and latency/gate results. Raw artifacts and the pre-refactor snapshot remain under `.cache/refactor-audit`, `.cache/free-tier-refactor-final` and `.cache/render-atlas-refactor-default`. See [implementation status](implementation.md) and [verification history](verification.md) for the broader project context.
