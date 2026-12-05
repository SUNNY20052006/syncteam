import { describe, it, expect } from 'vitest';
import bcrypt from 'bcryptjs';
import { createPasswordService } from '../apps/api/src/passwords';

describe('bounded password worker', () => {
  it('keeps bcrypt cost and existing hash compatibility while leaving the event loop responsive', async () => {
    const service = createPasswordService(true);
    try {
      let ticks = 0;
      const timer = setInterval(() => ticks++, 10);
      const hash = await service.hash('worker test password', 12);
      clearInterval(timer);
      expect(bcrypt.getRounds(hash)).toBe(12);
      expect(ticks).toBeGreaterThan(5);
      expect(await service.compare('worker test password', hash)).toBe(true);
      expect(await service.compare('wrong password', hash)).toBe(false);
      expect(await bcrypt.compare('worker test password', hash)).toBe(true);
    } finally {
      await service.close();
    }
  });
  it('bounds admission, rejects unsupported costs and shuts down queued work', async () => {
    const service = createPasswordService(true);
    const work = Array.from({ length: 9 }, () =>
      service.hash('bounded test password', 12).then(
        () => 'ok',
        (e) => e.code,
      ),
    );
    await expect(service.hash('test password', 10)).rejects.toThrow('cost');
    await service.close();
    expect(await Promise.all(work)).toEqual(Array(9).fill('AUTH_BUSY'));
    await expect(service.compare('x', 'y')).rejects.toMatchObject({ code: 'AUTH_BUSY' });
  });
});
