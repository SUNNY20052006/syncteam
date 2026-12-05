import bcrypt from 'bcryptjs';
import { Worker } from 'node:worker_threads';
import { HttpError } from '@syncteam/server';

export interface PasswordService {
  hash(password: string, rounds: number): Promise<string>;
  compare(password: string, hash: string): Promise<boolean>;
  close(): Promise<void>;
}
type Job = {
  id: number;
  operation: 'hash' | 'compare';
  password: string;
  hash?: string;
  resolve: (result: string | boolean) => void;
  reject: (error: Error) => void;
};
const busy = () => new HttpError(503, 'AUTH_BUSY', 'Sign-in is busy. Please try again shortly.');

// One bounded worker keeps bcrypt's CPU work off the canvas event loop. It does
// not increase the host's CPU allowance or change the stored bcrypt algorithm.
export function createPasswordService(
  enabled = process.env.AUTH_PASSWORD_WORKER === '1',
): PasswordService {
  if (!enabled)
    return {
      hash: (password, rounds) => bcrypt.hash(password, rounds),
      compare: (password, hash) => bcrypt.compare(password, hash),
      close: async () => {},
    };
  let worker: Worker | undefined;
  let active: Job | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sequence = 0;
  let closed = false;
  const queue: Job[] = [];
  function failed(current: Worker) {
    if (worker !== current) return;
    worker = undefined;
    clearTimeout(timer);
    active?.reject(busy());
    active = undefined;
    void current.terminate();
    dispatch();
  }
  function dispatch() {
    if (active || closed || !queue.length) return;
    if (!worker) {
      const current = import.meta.url.endsWith('.ts')
        ? new Worker(
            `import('tsx/esm/api').then(({register})=>{register();return import(${JSON.stringify(new URL('./password-worker.ts', import.meta.url).href)});})`,
            { eval: true, resourceLimits: { maxOldGenerationSizeMb: 32 } },
          )
        : new Worker(new URL('./password-worker.js', import.meta.url), {
            execArgv: [],
            resourceLimits: { maxOldGenerationSizeMb: 32 },
          });
      worker = current;
      current.on('message', (reply: { id: number; result?: string | boolean; error?: boolean }) => {
        if (current !== worker || !active || reply.id !== active.id) return;
        clearTimeout(timer);
        const job = active;
        active = undefined;
        if (
          reply.error ||
          typeof reply.result !== (job.operation === 'hash' ? 'string' : 'boolean')
        )
          job.reject(busy());
        else job.resolve(reply.result!);
        current.unref();
        dispatch();
      });
      current.on('error', () => failed(current));
      current.on('exit', () => failed(current));
    }
    active = queue.shift()!;
    worker.ref();
    const current = worker;
    timer = setTimeout(() => failed(current), 30000);
    const { id, operation, password, hash } = active;
    current.postMessage({ id, operation, password, hash });
  }
  function run(operation: Job['operation'], password: string, hash?: string) {
    if (
      closed ||
      queue.length + Number(!!active) >= 8 ||
      Buffer.byteLength(password) > 72 ||
      (hash && hash.length > 128)
    )
      return Promise.reject(busy());
    return new Promise<string | boolean>((resolve, reject) => {
      queue.push({ id: ++sequence, operation, password, hash, resolve, reject });
      dispatch();
    });
  }
  return {
    hash: (password, rounds) =>
      rounds === 12
        ? (run('hash', password) as Promise<string>)
        : Promise.reject(new Error('Password cost must remain 12')),
    compare: (password, hash) => run('compare', password, hash) as Promise<boolean>,
    close: async () => {
      closed = true;
      clearTimeout(timer);
      active?.reject(busy());
      active = undefined;
      for (const job of queue.splice(0)) job.reject(busy());
      const current = worker;
      worker = undefined;
      await current?.terminate();
    },
  };
}
