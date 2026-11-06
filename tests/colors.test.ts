import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  addObject,
  patchObject,
  readObjects,
  validateDocument,
  LOCAL_ORIGIN,
  REMOTE_ORIGIN,
} from '@syncteam/shared';
import { colorChannel, primaryColorFor, textColorFor } from '../apps/web/src/colors';

describe('canvas colors', () => {
  it('keeps legacy labels readable and respects explicit text colors', () => {
    expect(textColorFor({ type: 'text', fill: '#ede9fe' })).toBe('#393642');
    expect(textColorFor({ type: 'connector', fill: '#ffffff', stroke: '#bb2277' })).toBe('#bb2277');
    expect(textColorFor({ type: 'rectangle', fill: '#fff' })).toBe('#393642');
    expect(textColorFor({ type: 'sticky', fill: '#003366' })).toBe('#ffffff');
    expect(textColorFor({ type: 'sticky', fill: '#003366', textColor: '#ff0000' })).toBe('#ff0000');
  });
  it('addresses the visible color channel for shapes, text, and open strokes', () => {
    for (const type of [
      'rectangle',
      'rounded',
      'sticky',
      'ellipse',
      'diamond',
      'triangle',
      'terminal',
      'input',
      'database',
      'document',
    ])
      expect(colorChannel(type)).toBe('fill');
    for (const type of ['pen', 'line', 'connector']) expect(colorChannel(type)).toBe('stroke');
    expect(colorChannel('text')).toBe('textColor');
    const doc = new Y.Doc();
    addObject(doc, { id: 'a', type: 'text', x: 0, y: 0, textColor: '#ff0000' });
    expect(primaryColorFor(readObjects(doc)[0])).toBe('#ff0000');
    doc.destroy();
  });
  it('syncs independent text and fill colors while local undo preserves remote color edits', () => {
    const a = new Y.Doc(),
      b = new Y.Doc();
    addObject(a, { id: 'a', type: 'sticky', x: 0, y: 0 });
    Y.applyUpdateV2(b, Y.encodeStateAsUpdateV2(a), REMOTE_ORIGIN);
    const undo = new Y.UndoManager(a.getMap('objects'), {
      trackedOrigins: new Set([LOCAL_ORIGIN]),
    });
    patchObject(a, 'a', { textColor: '#112233' });
    patchObject(b, 'a', { fill: '#aabbcc' });
    Y.applyUpdateV2(a, Y.encodeStateAsUpdateV2(b), REMOTE_ORIGIN);
    Y.applyUpdateV2(b, Y.encodeStateAsUpdateV2(a), REMOTE_ORIGIN);
    expect(readObjects(a)).toEqual(readObjects(b));
    expect(readObjects(a)[0]).toMatchObject({ fill: '#aabbcc', textColor: '#112233' });
    undo.undo();
    expect(readObjects(a)[0].textColor).toBeUndefined();
    expect(readObjects(a)[0].fill).toBe('#aabbcc');
    a.destroy();
    b.destroy();
  });
  it('accepts old documents and validates optional text colors', () => {
    const doc = new Y.Doc();
    addObject(doc, { id: 'a', type: 'text', x: 0, y: 0 });
    expect(() => validateDocument(doc)).not.toThrow();
    patchObject(doc, 'a', { textColor: '#12abef' });
    expect(() => validateDocument(doc)).not.toThrow();
    patchObject(doc, 'a', { textColor: 'not-a-color' });
    expect(() => validateDocument(doc)).toThrow('Invalid text color');
    doc.destroy();
  });
});
