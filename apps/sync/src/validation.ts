import * as Y from 'yjs';
import {
  deletedEdgeReferences,
  objectsMap,
  validateDocument,
  REMOTE_ORIGIN,
  imageIdSchema,
  MAX_BOARD_IMAGE_IDENTITIES,
  MAX_OBJECTS,
  CONFLICT_FIELDS,
} from '@syncteam/shared';
export type ValidationInput = {
  state: Uint8Array;
  updates: { payload: Uint8Array; offline: boolean }[];
  incremental: boolean;
};
export type ValidationResult = {
  accepted: number[];
  rejected: number[];
  update: Uint8Array;
  arrivals: string[];
  cpuMs: number;
  wallMs?: number;
  imageIds?: string[];
  deletedIds?: string[];
};
export function applyValidatedChanges(
  doc: Y.Doc,
  updates: ValidationInput['updates'],
  incremental: boolean,
  imageIds = new Set<string>(),
  deletedIds = new Set<string>(),
) {
  const objects = objectsMap(doc),
    changed = new Set<string>(),
    offline = new Set<string>();
  let currentOffline = false;
  const referenced = new Set<string>();
  const choices = doc.getMap(CONFLICT_FIELDS),
    changedChoices = new Set<string>();
  const collectChoices = (events: Y.YEvent<any>[]) => {
    for (const event of events) {
      if (event.target === choices)
        for (const key of event.changes.keys.keys()) changedChoices.add(key);
      else if (typeof event.path[0] === 'string') changedChoices.add(event.path[0]);
    }
  };
  const collect = (events: Y.YEvent<any>[]) => {
    for (const event of events) {
      const keys =
        event.target === objects
          ? [...event.changes.keys.keys()]
          : typeof event.path[0] === 'string'
            ? [event.path[0]]
            : [];
      for (const key of keys) {
        changed.add(key);
        if (currentOffline) offline.add(key);
        const object = objects.get(key);
        if (
          referenced.size <= MAX_BOARD_IMAGE_IDENTITIES &&
          object?.get('type') === 'image' &&
          imageIdSchema.safeParse(object.get('imageId')).success
        )
          referenced.add(object.get('imageId'));
      }
    }
  };
  objects.observeDeep(collect);
  choices.observeDeep(collectChoices);
  try {
    for (const update of updates) {
      currentOffline = update.offline;
      Y.applyUpdateV2(doc, update.payload);
    }
  } finally {
    objects.unobserveDeep(collect);
    choices.unobserveDeep(collectChoices);
  }
  validateDocument(
    doc,
    incremental ? changed : undefined,
    incremental ? changedChoices : undefined,
  );
  let fresh = 0;
  for (const id of referenced) if (!imageIds.has(id)) fresh++;
  if (imageIds.size + fresh > MAX_BOARD_IMAGE_IDENTITIES)
    throw new Error('Image recovery reference limit exceeded');
  for (const id of referenced) imageIds.add(id);
  for (const id of changed) if (id.length <= 64 && !objects.has(id)) deletedIds.add(id);
  return [...offline].filter((id) => objects.has(id));
}
export function prepareRetained(
  doc: Y.Doc,
  updates: ValidationInput['updates'],
  incremental: boolean,
): ValidationResult {
  const started = performance.now(),
    cpu = process.threadCpuUsage();
  const imageIds = new Set<string>(),
    deletedIds = new Set<string>();
  const arrivals = applyValidatedChanges(doc, updates, incremental, imageIds, deletedIds);
  const stale = deletedEdgeReferences(doc);
  let repair: Uint8Array | undefined;
  const capture = (update: Uint8Array) => {
    repair = update;
  };
  doc.on('updateV2', capture);
  try {
    if (stale.length)
      doc.transact(() => {
        for (const { id, key } of stale) objectsMap(doc).get(id)?.delete(key);
      }, REMOTE_ORIGIN);
  } finally {
    doc.off('updateV2', capture);
  }
  if (stale.length)
    validateDocument(doc, incremental ? new Set(stale.map((s) => s.id)) : undefined);
  const usage = process.threadCpuUsage(cpu);
  return {
    accepted: updates.map((_, i) => i),
    rejected: [],
    update: Y.mergeUpdatesV2([...updates.map((u) => u.payload), ...(repair ? [repair] : [])]),
    arrivals: arrivals.filter((id) => objectsMap(doc).has(id)).slice(0, 100),
    cpuMs: (usage.user + usage.system) / 1000,
    wallMs: performance.now() - started,
    ...(imageIds.size ? { imageIds: [...imageIds].sort() } : {}),
    ...(deletedIds.size
      ? {
          deletedIds: [...deletedIds]
            .filter((id) => !objectsMap(doc).has(id))
            .slice(0, MAX_OBJECTS),
        }
      : {}),
  };
}
export function prepareBatch(input: ValidationInput): ValidationResult {
  const started = performance.now();
  const cpu = process.threadCpuUsage();
  let candidate = new Y.Doc();
  const accepted: number[] = [],
    rejected: number[] = [],
    arrivals = new Set<string>();
  const imageIds = new Set<string>(),
    deletedIds = new Set<string>();
  function apply(doc: Y.Doc, updates: ValidationInput['updates']) {
    return applyValidatedChanges(doc, updates, input.incremental, imageIds, deletedIds);
  }
  try {
    Y.applyUpdateV2(candidate, input.state);
    try {
      for (const id of apply(candidate, input.updates)) arrivals.add(id);
      accepted.push(...input.updates.map((_, i) => i));
    } catch {
      candidate.destroy();
      candidate = new Y.Doc();
      Y.applyUpdateV2(candidate, input.state);
      let remaining = input.updates.map((_, index) => index);
      while (remaining.length) {
        const deferred: number[] = [];
        let progress = false;
        for (const index of remaining) {
          const next = new Y.Doc();
          try {
            Y.applyUpdateV2(next, Y.encodeStateAsUpdateV2(candidate));
            const changed = apply(next, [input.updates[index]]);
            candidate.destroy();
            candidate = next;
            accepted.push(index);
            progress = true;
            for (const id of changed) arrivals.add(id);
          } catch (error) {
            next.destroy();
            if (error instanceof Error && error.message === 'Missing update dependencies')
              deferred.push(index);
            else rejected.push(index);
          }
        }
        if (!progress) {
          rejected.push(...deferred);
          break;
        }
        remaining = deferred;
      }
      accepted.sort((a, b) => a - b);
      rejected.sort((a, b) => a - b);
    }
    const stale = deletedEdgeReferences(candidate);
    let repair: Uint8Array | undefined;
    const capture = (update: Uint8Array) => {
      repair = update;
    };
    candidate.on('updateV2', capture);
    try {
      if (stale.length)
        candidate.transact(() => {
          for (const { id, key } of stale) objectsMap(candidate).get(id)?.delete(key);
        }, REMOTE_ORIGIN);
    } finally {
      candidate.off('updateV2', capture);
    }
    // apply() already checked the final candidate, including global limits.
    // Only a repair changes it afterwards and needs another complete check.
    if (stale.length)
      validateDocument(candidate, input.incremental ? new Set(stale.map((s) => s.id)) : undefined);
    const usage = process.threadCpuUsage(cpu);
    return {
      accepted,
      rejected,
      update: Y.mergeUpdatesV2([
        ...accepted.map((i) => input.updates[i].payload),
        ...(repair ? [repair] : []),
      ]),
      arrivals: [...arrivals].filter((id) => objectsMap(candidate).has(id)).slice(0, 100),
      cpuMs: (usage.user + usage.system) / 1000,
      wallMs: performance.now() - started,
      ...(imageIds.size ? { imageIds: [...imageIds].sort() } : {}),
      ...(deletedIds.size
        ? {
            deletedIds: [...deletedIds]
              .filter((id) => !objectsMap(candidate).has(id))
              .slice(0, MAX_OBJECTS),
          }
        : {}),
    };
  } finally {
    candidate.destroy();
  }
}
