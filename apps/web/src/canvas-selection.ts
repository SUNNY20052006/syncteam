import {
  isEdge,
  objectBounds,
  unionBounds as selectionBounds,
  type Bounds,
  type CanvasObject,
} from '@syncteam/shared';
export { unionBounds as selectionBounds } from '@syncteam/shared';

export function groupSelection(objects: CanvasObject[], ids: string[]) {
  if (!ids.length) return [];
  const existing = new Set(objects.map((o) => o.id));
  const selection = new Set(ids.filter((id) => existing.has(id)));
  const groups = new Set(
    objects.filter((o) => selection.has(o.id) && o.groupId).map((o) => o.groupId),
  );
  for (const o of objects) if (o.groupId && groups.has(o.groupId)) selection.add(o.id);
  return [...selection];
}

export type ArrangeAction =
  'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom' | 'horizontal' | 'vertical';
export function arrangeSelection(
  objects: CanvasObject[],
  selection: string[],
  action: ArrangeAction,
) {
  const ids = new Set(groupSelection(objects, selection));
  const units = new Map<string, CanvasObject[]>();
  const movableGroups = new Set(
    objects
      .filter((o) => ids.has(o.id) && o.groupId && !(isEdge(o.type) && (o.fromId || o.toId)))
      .map((o) => o.groupId),
  );
  for (const o of objects) {
    if (!ids.has(o.id) || (isEdge(o.type) && (o.fromId || o.toId) && !movableGroups.has(o.groupId)))
      continue;
    const key = o.groupId ?? o.id;
    if (!units.has(key)) units.set(key, []);
    units.get(key)!.push(o);
  }
  const items = [...units.values()].map((members) => ({
    members,
    bounds: selectionBounds(members.map((o) => objectBounds(o, objects)))!,
  }));
  const result = new Map<string, { x: number; y: number }>();
  if (items.length < (['horizontal', 'vertical'].includes(action) ? 3 : 2)) return result;
  const whole = selectionBounds(items.map((i) => i.bounds))!;
  const horizontal = ['left', 'center', 'right', 'horizontal'].includes(action);
  const axis = horizontal ? 'x' : 'y',
    dimension = horizontal ? 'w' : 'h';
  items.sort((a, b) => a.bounds[axis] - b.bounds[axis]);
  const gap =
    (whole[dimension] - items.reduce((sum, i) => sum + i.bounds[dimension], 0)) /
    (items.length - 1);
  let cursor = whole[axis];
  for (const item of items) {
    const b = item.bounds;
    const target = ['horizontal', 'vertical'].includes(action)
      ? cursor
      : ['center', 'middle'].includes(action)
        ? whole[axis] + (whole[dimension] - b[dimension]) / 2
        : ['right', 'bottom'].includes(action)
          ? whole[axis] + whole[dimension] - b[dimension]
          : whole[axis];
    const delta = target - b[axis];
    for (const o of item.members) {
      if (isEdge(o.type) && (o.fromId || o.toId)) continue;
      result.set(o.id, { x: o.x + (horizontal ? delta : 0), y: o.y + (horizontal ? 0 : delta) });
    }
    cursor += b[dimension] + gap;
  }
  return result;
}

export function layeredLayout(objects: CanvasObject[], selection: string[]) {
  const selected = new Set(selection);
  const nodes = objects
    .filter((o) => selected.has(o.id) && !isEdge(o.type) && o.type !== 'pen')
    .sort((a, b) => a.x - b.x || a.y - b.y || a.id.localeCompare(b.id));
  const ids = new Set(nodes.map((o) => o.id));
  const parents = new Map(nodes.map((o) => [o.id, new Set<string>()]));
  const children = new Map(nodes.map((o) => [o.id, new Set<string>()]));
  for (const edge of objects) {
    if (
      isEdge(edge.type) &&
      edge.fromId &&
      edge.toId &&
      edge.fromId !== edge.toId &&
      ids.has(edge.fromId) &&
      ids.has(edge.toId)
    ) {
      parents.get(edge.toId)!.add(edge.fromId);
      children.get(edge.fromId)!.add(edge.toId);
    }
  }
  const ranks = new Map(nodes.map((o) => [o.id, 0]));
  const order = new Map([...ids].map((id, i) => [id, i]));
  let ready = [...ids].filter((id) => !parents.get(id)!.size);
  while (parents.size) {
    // Process one complete layer at a time. With cycles, preserve the original
    // deterministic choice of the first remaining node to break the cycle.
    const batch = ready.length ? ready : [parents.keys().next().value!];
    ready = [];
    for (const id of batch) {
      parents.delete(id);
      for (const child of children.get(id)!) {
        const incoming = parents.get(child);
        if (!incoming) continue;
        incoming.delete(id);
        ranks.set(child, Math.max(ranks.get(child)!, ranks.get(id)! + 1));
        if (!incoming.size) ready.push(child);
      }
    }
    ready.sort((a, b) => order.get(a)! - order.get(b)!);
  }
  const bounds = new Map(nodes.map((o) => [o.id, objectBounds(o, objects)]));
  const start = selectionBounds([...bounds.values()]);
  if (!start) return [];
  const columns = new Map<number, CanvasObject[]>();
  for (const node of nodes) {
    const rank = ranks.get(node.id)!;
    const column = columns.get(rank) ?? [];
    column.push(node);
    columns.set(rank, column);
  }
  const positions = [];
  let x = start.x;
  for (const [, column] of [...columns].sort(([a], [b]) => a - b)) {
    let y = start.y;
    for (const o of column) {
      const box = bounds.get(o.id)!;
      positions.push({ id: o.id, x: x + o.x - box.x, y: y + o.y - box.y });
      y += box.h + 44;
    }
    x += Math.max(...column.map((o) => bounds.get(o.id)!.w)) + 96;
  }
  return positions;
}

export function alignDrag(
  moving: Bounds,
  delta: { x: number; y: number },
  targets: Bounds[],
  tolerance: number,
) {
  function axis(key: 'x' | 'y', size: 'w' | 'h') {
    let correction = 0;
    let guide: number | undefined;
    let best = tolerance;
    for (const target of targets) {
      for (const position of [
        target[key],
        target[key] + target[size] / 2,
        target[key] + target[size],
      ]) {
        for (const offset of [0, moving[size] / 2, moving[size]]) {
          const distance = position - (moving[key] + delta[key] + offset);
          if (Math.abs(distance) >= best) continue;
          best = Math.abs(distance);
          correction = distance;
          guide = position;
        }
      }
    }
    return { value: delta[key] + correction, guide };
  }
  const x = axis('x', 'w');
  const y = axis('y', 'h');
  return { x: x.value, y: y.value, guides: { x: x.guide, y: y.guide } };
}
