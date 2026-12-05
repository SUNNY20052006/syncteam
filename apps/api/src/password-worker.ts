import { parentPort } from 'node:worker_threads';
import bcrypt from 'bcryptjs';

parentPort!.on(
  'message',
  ({
    id,
    operation,
    password,
    hash,
  }: {
    id: number;
    operation: string;
    password: string;
    hash?: string;
  }) => {
    try {
      const result =
        operation === 'hash' ? bcrypt.hashSync(password, 12) : bcrypt.compareSync(password, hash!);
      parentPort!.postMessage({ id, result });
    } catch {
      parentPort!.postMessage({ id, error: true });
    }
  },
);
