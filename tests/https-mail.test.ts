import { afterEach, describe, expect, it, vi } from 'vitest';
import { emailDeliveryConfigured } from '@syncteam/server';
import { invitationTransport } from '../apps/api/src/invitation-mail';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
describe('HTTPS transactional email', () => {
  it('uses a server-side provider key and supports verification, reset and invitation text', async () => {
    vi.stubEnv('BREVO_API_KEY', 'isolated-test-api-key');
    vi.stubEnv('INVITE_FROM', 'SyncTeam <verified@example.com>');
    const fetcher = vi
      .fn()
      .mockResolvedValue(new Response('{"messageId":"test"}', { status: 201 }));
    vi.stubGlobal('fetch', fetcher);
    expect(emailDeliveryConfigured()).toBe(true);
    expect(
      await invitationTransport()(
        'member@example.com',
        'Verify your email',
        'Open https://example.com/verify#proof',
      ),
    ).toBe('sent');
    const [url, options] = fetcher.mock.calls[0];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(options.headers['api-key']).toBe('isolated-test-api-key');
    expect(JSON.parse(options.body)).toEqual({
      sender: { name: 'SyncTeam', email: 'verified@example.com' },
      to: [{ email: 'member@example.com' }],
      subject: 'Verify your email',
      textContent: 'Open https://example.com/verify#proof',
    });
    expect(options.redirect).toBe('error');
  });
  it('reports quota, authorization and network failures for outbox retry, without pretending delivery succeeded', async () => {
    vi.stubEnv('BREVO_API_KEY', 'isolated-test-api-key');
    vi.stubEnv('INVITE_FROM', 'verified@example.com');
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response('{}', { status: 429 }))
      .mockResolvedValueOnce(new Response('{}', { status: 401 }))
      .mockRejectedValueOnce(new Error('timeout'));
    vi.stubGlobal('fetch', fetcher);
    const deliver = invitationTransport();
    for (let n = 0; n < 3; n++)
      expect(await deliver('member@example.com', 'Reset', 'proof')).toBe('failed');
  });
});
