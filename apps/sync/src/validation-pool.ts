import { Worker } from 'node:worker_threads';
import { randomUUID } from 'node:crypto';
import * as Y from 'yjs';
import { HttpError } from '@syncteam/server';
import { prepareBatch, type ValidationInput, type ValidationResult } from './validation';
import type { ValidationKey, CacheReply, CacheStats } from './validation-cache';
export type ValidationCommand =
  | { operation: 'stateless'; input: ValidationInput }
  | { operation: 'load'; key: ValidationKey; state: Uint8Array }
  | {
      operation: 'prepare';
      key: ValidationKey;
      updates: ValidationInput['updates'];
      incremental: boolean;
    }
  | { operation: 'commit'; key: ValidationKey; sequence: number }
  | { operation: 'discard'; key: ValidationKey }
  | { operation: 'touch'; key: ValidationKey };
export type WorkerResponse = {
  requestId: number;
  generation: string;
  result?: ValidationResult;
  reply?: CacheReply;
  stats?: CacheStats;
  error?: string;
};
type Job = {
  command: ValidationCommand;
  bytes: number;
  requestId: number;
  generation?: string;
  resolve: (value: WorkerResponse) => void;
  reject: (error: unknown) => void;
};
type Slot = {
  worker: Worker;
  generation: string;
  job?: Job;
  timer?: ReturnType<typeof setTimeout>;
};
export type PreparedValidation = { result: ValidationResult; key?: ValidationKey };
export class ValidationPool {
  private slots: Slot[] = [];
  private queue: Job[] = [];
  private bytes = 0;
  private closing = false;
  private sequence = 0;
  private keys = new Map<string, ValidationKey>();
  private cacheStats?: CacheStats;
  private counters = { hits: 0, misses: 0, reloads: 0, evictions: 0 };
  private previousStats = new Map<string, CacheStats>();
  readonly cached = process.env.SYNC_VALIDATION_CACHE === '1';
  private readonly maxBytes = Number(process.env.SYNC_VALIDATION_MAX_BYTES ?? 64 * 1024 * 1024);
  constructor(private count = Number(process.env.SYNC_VALIDATION_WORKERS ?? 2)) {
    if (!Number.isInteger(count) || count < 0 || count > 8)
      throw new Error('SYNC_VALIDATION_WORKERS must be between 0 and 8');
    if (this.cached && count !== 1)
      throw new Error('Versioned validation cache requires exactly one worker');
    if (!Number.isSafeInteger(this.maxBytes) || this.maxBytes < 1024 * 1024)
      throw new Error('SYNC_VALIDATION_MAX_BYTES must be at least 1 MiB');
  }
  get stats() {
    return {
      ...this.counters,
      entries: this.cacheStats?.entries ?? 0,
      prepared: this.cacheStats?.prepared ?? 0,
      decodedBytes: this.cacheStats?.decodedBytes ?? 0,
      queuedBytes: this.bytes,
      workers: this.slots.length,
    };
  }
  private spawn() {
    const heap = Number(process.env.SYNC_VALIDATION_HEAP_MB ?? 0);
    if (!Number.isInteger(heap) || heap < 0 || (heap > 0 && heap < 64))
      throw new Error('Validation heap must be zero or at least 64 MiB');
    const limits = heap ? { resourceLimits: { maxOldGenerationSizeMb: heap } } : {};
    const worker = import.meta.url.endsWith('.ts')
      ? new Worker(
          `import('tsx/esm/api').then(({register})=>{register();return import(${JSON.stringify(new URL('./validation-worker.ts', import.meta.url).href)});})`,
          { eval: true, ...limits },
        )
      : new Worker(new URL('./validation-worker.js', import.meta.url), { execArgv: [], ...limits });
    const slot: Slot = { worker, generation: randomUUID() };
    this.slots.push(slot);
    worker.on('message', (message: WorkerResponse) => {
      if (
        !slot.job ||
        message.requestId !== slot.job.requestId ||
        message.generation !== slot.generation
      )
        return;
      const job = slot.job;
      if (
        'key' in job.command &&
        message.reply &&
        JSON.stringify(message.reply.key) !== JSON.stringify(job.command.key)
      )
        return;
      slot.job = undefined;
      clearTimeout(slot.timer);
      this.bytes -= job.bytes;
      if (message.stats) {
        const previous = this.previousStats.get(slot.generation);
        for (const name of ['hits', 'misses', 'reloads', 'evictions'] as const)
          this.counters[name] += Math.max(0, message.stats[name] - (previous?.[name] ?? 0));
        this.previousStats.set(slot.generation, message.stats);
        this.cacheStats = message.stats;
      }
      if (message.error)
        job.reject(
          new HttpError(
            job.command.operation === 'stateless' ? 400 : 503,
            job.command.operation === 'stateless' ? 'UPDATE_REJECTED' : 'VALIDATION_STATE',
            'Validation state changed; local changes are retained.',
          ),
        );
      else job.resolve(message);
      this.dispatch();
    });
    const failed = () => {
      if (!this.slots.includes(slot)) return;
      this.slots = this.slots.filter((s) => s !== slot);
      clearTimeout(slot.timer);
      this.previousStats.delete(slot.generation);
      if (this.cached) this.cacheStats = undefined;
      for (const [id, key] of this.keys)
        if (key.workerGeneration === slot.generation) this.keys.delete(id);
      if (slot.job) {
        const interrupted = slot.job;
        slot.job = undefined;
        this.bytes -= interrupted.bytes;
        interrupted.reject(
          new HttpError(
            503,
            'VALIDATION_BUSY',
            'Validation interrupted; local changes are retained.',
          ),
        );
      }
      void worker.terminate();
      if (!this.closing) this.dispatch();
    };
    worker.on('error', failed);
    worker.on('exit', failed);
    return slot;
  }
  private dispatch() {
    if (this.closing) return;
    for (const slot of this.slots.filter((s) => !s.job)) this.assign(slot);
    while (this.queue.length && this.slots.length < this.count) this.assign(this.spawn());
  }
  private assign(slot: Slot) {
    if (!this.queue.length) return;
    const job = this.queue.shift()!;
    if (job.generation && job.generation !== slot.generation) {
      this.bytes -= job.bytes;
      job.reject(new HttpError(503, 'VALIDATION_STATE', 'Validation worker changed.'));
      this.assign(slot);
      return;
    }
    slot.job = job;
    slot.timer = setTimeout(() => void slot.worker.terminate(), 15000);
    slot.worker.postMessage({
      ...job.command,
      requestId: job.requestId,
      generation: slot.generation,
    });
  }
  private request(
    command: ValidationCommand,
    bytes = 0,
    generation?: string,
  ): Promise<WorkerResponse> {
    if (this.closing) return Promise.reject(new HttpError(503, 'CLOSING', 'Server restarting.'));
    if (this.bytes + bytes > this.maxBytes)
      return Promise.reject(
        new HttpError(
          429,
          'VALIDATION_BUSY',
          'Validation capacity is busy; local changes are retained.',
        ),
      );
    this.bytes += bytes;
    return new Promise((resolve, reject) => {
      this.queue.push({ command, bytes, requestId: ++this.sequence, generation, resolve, reject });
      this.dispatch();
    });
  }
  async run(input: ValidationInput): Promise<ValidationResult> {
    if (this.closing) throw new HttpError(503, 'CLOSING', 'Server restarting.');
    if (!this.count) return prepareBatch(input);
    return (
      await this.request(
        { operation: 'stateless', input },
        input.state.byteLength + input.updates.reduce((n, u) => n + u.payload.byteLength, 0),
      )
    ).result!;
  }
  async warm() {
    if (!this.count) return;
    const doc = new Y.Doc();
    try {
      await this.run({ state: Y.encodeStateAsUpdateV2(doc), updates: [], incremental: false });
    } finally {
      doc.destroy();
    }
  }
  async prime(
    revision: Pick<ValidationKey, 'boardId' | 'ownerEpoch' | 'committedSequence'>,
    state: () => Uint8Array,
  ) {
    if (!this.cached) return;
    const slot = this.slots[0] ?? this.spawn();
    const key: ValidationKey = {
      ...revision,
      workerGeneration: slot.generation,
      batchId: randomUUID(),
    };
    const encoded = state();
    try {
      const loaded = await this.request(
        { operation: 'load', key, state: encoded },
        encoded.byteLength,
        slot.generation,
      );
      if (loaded.reply?.status === 'loaded') this.keys.set(key.boardId, key);
    } catch (error) {
      await this.discard(key);
      throw error;
    }
  }
  async prepare(
    revision: Pick<ValidationKey, 'boardId' | 'ownerEpoch' | 'committedSequence'>,
    updates: ValidationInput['updates'],
    incremental: boolean,
    state: () => Uint8Array,
  ): Promise<PreparedValidation> {
    if (!this.cached) return { result: await this.run({ state: state(), updates, incremental }) };
    const slot = this.slots[0] ?? this.spawn();
    const key: ValidationKey = {
      ...revision,
      workerGeneration: slot.generation,
      batchId: randomUUID(),
    };
    const command: ValidationCommand = { operation: 'prepare', key, updates, incremental };
    const bytes = updates.reduce((n, u) => n + u.payload.byteLength, 0);
    try {
      let response = await this.request(command, bytes, slot.generation);
      if (response.reply?.status === 'miss') {
        const encoded = state();
        const loaded = await this.request(
          { operation: 'load', key, state: encoded },
          encoded.byteLength,
          slot.generation,
        );
        if (loaded.reply?.status === 'capacity')
          throw new HttpError(
            503,
            'VALIDATION_BUSY',
            'Validation memory capacity is busy; local changes are retained.',
          );
        response = await this.request(command, bytes, slot.generation);
      }
      if (response.reply?.status === 'reload') {
        this.keys.delete(key.boardId);
        return { result: await this.run({ state: state(), updates, incremental }) };
      }
      if (response.reply?.status !== 'prepared' || !response.reply.result)
        throw new HttpError(503, 'VALIDATION_STATE', 'Validation revision changed.');
      this.keys.set(key.boardId, key);
      return { result: response.reply.result, key };
    } catch (error) {
      await this.discard(key);
      throw error;
    }
  }
  async commit(key: ValidationKey | undefined, sequence: number) {
    if (!key) return;
    try {
      await this.request({ operation: 'commit', key, sequence }, 0, key.workerGeneration);
      this.keys.set(key.boardId, { ...key, committedSequence: sequence });
    } catch {
      await this.discard(
        key,
      ); /* Durable coordinator state remains authoritative after a worker failure. */
    }
  }
  async discard(key: ValidationKey | undefined) {
    if (!key) return;
    try {
      await this.request({ operation: 'discard', key }, 0, key.workerGeneration);
    } catch {
      /* A replacement worker starts empty. */
    }
    if (this.keys.get(key.boardId)?.batchId === key.batchId) this.keys.delete(key.boardId);
  }
  async forget(boardId: string) {
    await this.discard(this.keys.get(boardId));
  }
  async keepActive(boardId: string) {
    const key = this.keys.get(boardId);
    if (key) await this.request({ operation: 'touch', key }, 0, key.workerGeneration);
  }
  async restart() {
    await Promise.all(this.slots.map((slot) => slot.worker.terminate()));
  }
  async close() {
    this.closing = true;
    for (const job of this.queue.splice(0))
      job.reject(new HttpError(503, 'CLOSING', 'Server restarting.'));
    for (const slot of this.slots) {
      clearTimeout(slot.timer);
      slot.job?.reject(new HttpError(503, 'CLOSING', 'Server restarting.'));
    }
    await Promise.all(this.slots.map((s) => s.worker.terminate()));
    this.slots = [];
    this.keys.clear();
    this.bytes = 0;
  }
}
