import { parentPort } from 'node:worker_threads';
import { prepareBatch } from './validation';
import { ValidationCache } from './validation-cache';
import type { ValidationCommand, WorkerResponse } from './validation-pool';
let cache: ValidationCache | undefined;
const sweep = setInterval(() => cache?.sweep(), 10000);
sweep.unref();
parentPort!.on(
  'message',
  (message: ValidationCommand & { requestId: number; generation: string }) => {
    const response: WorkerResponse = {
      requestId: message.requestId,
      generation: message.generation,
    };
    try {
      cache ??= new ValidationCache(message.generation);
      if (cache.generation !== message.generation) throw new Error('Worker generation changed');
      if (message.operation === 'stateless') response.result = prepareBatch(message.input);
      else if (message.operation === 'load')
        response.reply = cache.load(message.key, message.state);
      else if (message.operation === 'prepare')
        response.reply = cache.prepare(message.key, message.updates, message.incremental);
      else if (message.operation === 'commit')
        response.reply = cache.commit(message.key, message.sequence);
      else if (message.operation === 'touch') response.reply = cache.touch(message.key);
      else response.reply = cache.discard(message.key);
      response.stats = cache.stats;
      const update = response.result?.update ?? response.reply?.result?.update;
      parentPort!.postMessage(response, update ? [update.buffer as ArrayBuffer] : []);
    } catch {
      parentPort!.postMessage({
        ...response,
        error: 'Validation state could not be prepared.',
        stats: cache?.stats,
      });
    }
  },
);
