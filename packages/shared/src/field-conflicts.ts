import type * as Y from 'yjs';

export const CONFLICT_FIELDS = 'fieldChoices';
const numeric = new Set(['x', 'y', 'w', 'h', 'rotation', 'fontSize', 'strokeWidth', 'opacity']);
const colors = new Set(['fill', 'stroke', 'textColor']);
const anchors = new Set(['fromAnchor', 'toAnchor']);
type Scalar = string | number | boolean;
function validChoice(field: string, value: unknown): value is Scalar {
  if (numeric.has(field))
    return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 1e7;
  if (colors.has(field)) return typeof value === 'string' && /^#[0-9a-f]{3,8}$/i.test(value);
  if (field === 'bold' || field === 'italic') return typeof value === 'boolean';
  if (field === 'align') return ['left', 'center', 'right'].includes(value as string);
  if (anchors.has(field)) return ['top', 'right', 'bottom', 'left'].includes(value as string);
  return field === 'routing' && ['straight', 'elbow', 'curved'].includes(value as string);
}

type ChoiceKey = [id: string, field: string, writer: number];
function parseKey(key: string): ChoiceKey | undefined {
  if (key.length > 470) return;
  try {
    const value = JSON.parse(key);
    if (
      Array.isArray(value) &&
      value.length === 3 &&
      typeof value[0] === 'string' &&
      value[0].length <= 64 &&
      typeof value[1] === 'string' &&
      Number.isInteger(value[2]) &&
      value[2] >= 0 &&
      value[2] <= 0xffffffff &&
      JSON.stringify(value) === key
    )
      return value as ChoiceKey;
  } catch {
    /* Reject malformed keys during document validation. */
  }
}
const indexes = new WeakMap<Y.Doc, Map<string, Set<string>>>();
function keysByObject(doc: Y.Doc) {
  const existing = indexes.get(doc);
  if (existing) return existing;
  const choices = doc.getMap<Scalar>(CONFLICT_FIELDS);
  const index = new Map<string, Set<string>>();
  function update(key: string) {
    const parts = parseKey(key);
    if (!parts) return;
    const id = parts[0];
    if (choices.has(key)) {
      if (!index.has(id)) index.set(id, new Set());
      index.get(id)!.add(key);
    } else {
      const keys = index.get(id);
      keys?.delete(key);
      if (!keys?.size) index.delete(id);
    }
  }
  for (const key of choices.keys()) update(key);
  choices.observe((event) => {
    for (const key of event.keysChanged) update(key);
  });
  indexes.set(doc, index);
  return index;
}

// A write removes only choices it has seen. Separate writer keys allow an unseen
// concurrent value to survive Yjs's normal single-value resolution of the field.
export function recordChoice(
  doc: Y.Doc,
  id: string,
  field: string,
  value: unknown,
  previous: unknown,
) {
  if (!validChoice(field, value)) return;
  const choices = doc.getMap<Scalar>(CONFLICT_FIELDS);
  const observed = [...(keysByObject(doc).get(id) ?? [])].filter(
    (key) => parseKey(key)?.[1] === field && choices.has(key),
  );
  if (Object.is(previous, value) && observed.every((key) => Object.is(choices.get(key), value)))
    return;
  const key = JSON.stringify([id, field, doc.clientID]);
  for (const old of observed) if (old !== key) choices.delete(old);
  choices.set(key, value);
}
export function clearChoices(doc: Y.Doc, id: string) {
  for (const key of keysByObject(doc).get(id) ?? []) doc.getMap(CONFLICT_FIELDS).delete(key);
}
export function fieldConflicts(doc: Y.Doc, id: string) {
  const choices = doc.getMap<Scalar>(CONFLICT_FIELDS);
  const fields = new Map<string, Set<Scalar>>();
  for (const key of keysByObject(doc).get(id) ?? []) {
    const field = parseKey(key)?.[1];
    const value = choices.get(key);
    if (!field || value === undefined) continue;
    if (!fields.has(field)) fields.set(field, new Set());
    fields.get(field)!.add(value);
  }
  return [...fields]
    .filter(([, values]) => values.size > 1)
    .map(([field, values]) => ({
      field,
      values: [...values].sort((a, b) => String(a).localeCompare(String(b))),
    }))
    .sort((a, b) => a.field.localeCompare(b.field));
}
export function validateChoices(doc: Y.Doc, maxEntries: number, changedKeys?: ReadonlySet<string>) {
  const choices = doc.getMap(CONFLICT_FIELDS);
  if (choices.size > maxEntries) throw new Error('Board field-choice limit exceeded');
  const entries = changedKeys
    ? [...changedKeys].flatMap((key) =>
        choices.has(key) ? [[key, choices.get(key)] as const] : [],
      )
    : choices;
  for (const [key, value] of entries) {
    const parts = parseKey(key);
    if (!parts || !validChoice(parts[1], value)) throw new Error('Invalid field choice');
  }
}
