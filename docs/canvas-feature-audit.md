# Canvas feature audit — November 6, 2026

The November 15 [remaining-feature report](remaining-work-report.md) supersedes the historical missing-feature inventory below, including clipboard, range formatting, exports, offline assets/comments and performance measurements.

Scope: the visible canvas controls and canvas-related requirements in the unchanged PRD. The initial audit implemented color fixes and recorded five bug groups. The user subsequently authorized repairs to all five groups; their current status is below. The missing PRD features remain for the owner to prioritize.

The November 7 [P0 follow-up](p0-report.md) added touch pinch zoom, standalone arrows and full object-bound viewport culling. These no longer belong on the missing-feature list below.

The [toolbox follow-up](implementation.md#canvas-toolbox-text-placement-and-attached-edges) aligned the flowchart icons with the canvas shapes, enabled Text over existing objects, and added shape snapping for Line and Arrow.

## Color fixes delivered

- Shape/sticky fills accept presets and a custom color. New sticky notes honor the chosen fill; without a choice they retain their yellow default.
- The primary palette addresses the visible channel: shape fill, text color, or pen/line/connector stroke. Mixed selections update the appropriate channel for each object.
- Text color is independent of shape fill, appears while editing, and is included for shape/text labels in SVG. Old documents remain readable without a migration. Uncustomized shape labels choose a light/dark color against their fill.
- Choosing a drawing tool clears the previous object selection so choosing that tool's color does not accidentally recolor the old selection.
- Color changes support local undo/redo, real server synchronization, reload, and offline/reconnect. Viewer controls remain disabled. No journal/acknowledgement or Y.Text editing behavior was replaced.
- On phone widths, a **Style** button opens the previously inaccessible properties panel. Tall panels scroll.

The baseline reproduced a sticky note ignoring a chosen green fill and source-confirmed hard-coded text color. Rectangle preset fill already worked: the exported field and rendered pixel both matched `#fce1db` before these changes. That behavior was retained rather than reported as a new fix.

## Requested repairs completed

| Feature                     | Current behavior                                                                                                                          | Evidence                                                                                                            |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Move and resize lines       | Dragging, resizing, and rotating persist actual endpoints; negative, horizontal, and vertical lines work.                                 | Browser checks include undo/redo, remote-client equality, reload, and the original movement/endpoints assertions.   |
| Resize freehand pen strokes | Every point scales with the resize, and the rendered stroke follows the new extent.                                                       | Point-by-point scaling, rendered pixel bounds, other-client delivery, and reload pass.                              |
| Connector label formatting  | Bold, italic, size, color, and left/center/right alignment affect the rendered label and SVG.                                             | Browser pixel comparisons, stored fields, and collaborator equality pass.                                           |
| SVG fidelity                | Specialized silhouettes, connector labels/curves/arrowheads, smoothed pen paths, opacity, shadows, and measured text layout are exported. | Parsed SVG, rasterized output, and canvas/SVG text bounds pass. The tested text bounds differ by at most one pixel. |
| Fit to content              | Bounds include signed endpoints, rotations, live connector endpoints/control hulls, pen points, and stroke width.                         | Backward-line and rotated-shape rendered bounds fit within the available canvas area.                               |

The original seven failures now pass. [Before-fix primary report](canvas-audit-before-fixes.json) and [before-fix edge report](canvas-edge-before-fixes.json) retain the initial evidence. The latest two audit reports have **47 passes and zero failures**; the focused [repair report](canvas-fixes-verification.json) adds seven scenarios. Audit scripts continue collecting individual results but now return a failing exit code if a check or uncaught browser error fails.

## Missing or limited canvas features

The following are established from source inspection against the PRD, not failed browser tests for controls that already exist.

| Feature                        | Current limit                                                                                                                                                       | PRD                                                         |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| External clipboard interchange | Copy/paste works within one browser tab, including across boards. It does not import OS clipboard text/images/objects or transfer objects between independent tabs. | FR-C5 limitation                                            |
| Alignment/distribution actions | Optional smart guides align objects during dragging. Separate align and distribute commands are absent.                                                             | Canvas limitation                                           |
| Full-board PNG                 | PNG exports the current viewport. An automatic whole-board PNG export is absent.                                                                                    | FR-H3 limitation                                            |
| Mixed text formatting          | Size/color/bold/italic/alignment apply to the whole object; formatting individual character ranges is absent.                                                       | Current editor limit; beyond the tested whole-object basics |

## Working features exercised

- Every exposed basic/flowchart shape: rectangle, ellipse, decision, rounded, start/end, input/output, database, document, triangle, and line creation.
- Freehand creation, stroke color, thickness/opacity controls, text/shape-label entry and whole-object formatting, sticky notes, and object eraser.
- Click/shift/marquee selection, shape move/resize/rotation, multi-select move/resize/rotation, duplication, same-tab and cross-board copy/paste, deletion, stacking, and local color undo/redo.
- Independent grid visibility and snapping for shape creation, movement, and single unrotated shape resizing. Zoom, hand/space pan, fit-to-content, and shortcut help.
- Draw arrows or lines between shapes, follow moved nodes, and detach edges when a node is deleted. Saved routed connectors retain their routing, anchors, and styling controls.
- Upload and place images, see them on dashboard thumbnails, and choose straight, elbow, or curved routing on new lines and arrows.
- P2 adds minimap navigation, teammate viewport following, layered auto-layout, transient highlighter and laser marks, durable comment pins, and reconnect highlights. The phone export menu includes whole-board PDF and JSON backup and import. See [P2 implementation details](implementation.md#p2-features).
- Two-user color delivery, online reload, offline edits/reconnect, read-only colors, phone color controls, and PNG/JSON file creation. Text color is also checked in SVG output.
- Separate regression: sharing/presence, real collaborative editing, offline reload/reconnect, durable reload, revoked-user upload rejection, and retained JSON export.

## Evidence and scope limits

- [Primary browser audit](canvas-audit-verification.json) and [edge-case audit](canvas-edge-verification.json): 47 checks combined, all passing after repairs.
- [Focused repairs](canvas-fixes-verification.json): seven passing scenarios, including remote/reload persistence and SVG raster/text-layout verification. [SVG text comparison](svg-text-comparison.json) records the tested pixel offsets.
- [Three simultaneous users](three-user-verification.json): ten passing scenarios after the geometry/export changes.
- [Collaboration/offline regression](browser-verification.json) records its own results separately.
- `.cache/canvas-audit` retains the baseline, raw reports, and screenshots. Browser binaries/profiles/downloads, dependencies, MongoDB files, and temporary outputs stayed inside `D:\SyncTeam`.
- Tests use desktop Chromium and a phone-sized Chromium viewport. This is not certification of real touch hardware, every browser/SVG viewer, every rotated/negative-coordinate case, hostile input, or production load. Font rasterization may vary across viewers and installed fonts. Missing features were compared with source; they were not implemented for these repairs.
- The broader production-readiness limitations in [implementation status](implementation.md) still apply. Passing controls do not imply completion of the full PRD.
