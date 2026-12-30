import * as Y from 'yjs';
import {
  addObject,
  boardBounds,
  readObjects,
  type CanvasObject,
  type CreationCredit,
} from '@syncteam/shared';
export function relevantCredits(objects: CanvasObject[], credits: CreationCredit[]) {
  const ids = new Set(objects.map((o) => o.id));
  return credits.filter((c) => !c.objectIds || c.objectIds.some((id) => ids.has(id)));
}
// Attribution is an export annotation, never an extra collaborative edit.
export function creditedArtwork(objects: CanvasObject[], credits: CreationCredit[]) {
  const relevant = relevantCredits(objects, credits);
  if (!relevant.length) return objects;
  const names = [...new Set(relevant.map((c) => `${c.name} — ${c.creatorName}`))],
    bounds = boardBounds(objects),
    doc = new Y.Doc();
  try {
    addObject(doc, {
      id: 'export-creator-credit',
      type: 'text',
      x: bounds.x,
      y: bounds.y + bounds.h + 24,
      w: Math.max(420, bounds.w),
      h: Math.max(40, names.length * 20),
      fontSize: 12,
      align: 'left',
      fill: '#faf7ef',
      stroke: '#171715',
      textColor: '#171715',
      text:
        'Creator credits\n' +
        names.slice(0, 30).join('\n') +
        (names.length > 30 ? `\nAnd ${names.length - 30} more creators.` : ''),
    });
    return [...objects, ...readObjects(doc)];
  } finally {
    doc.destroy();
  }
}
