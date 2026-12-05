// Loaded explicitly by the isolated HTTPS test fixture, never by app startup.
import { createHash } from 'node:crypto';
const nativeFetch = globalThis.fetch;
const response = (value, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (input, init = {}) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url === 'https://api.brevo.com/v3/smtp/email')
    return response({ messageId: 'isolated-fixture-message' }, 201);
  const provider =
    url === 'https://oauth2.googleapis.com/token'
      ? 'google'
      : url === 'https://github.com/login/oauth/access_token'
        ? 'github'
        : undefined;
  if (provider) {
    const body = new URLSearchParams(init.body);
    const challenge = createHash('sha256')
      .update(body.get('code_verifier') ?? '')
      .digest('base64url');
    if (
      body.get('code') !== `fixture-${challenge}` ||
      body.get('client_secret') !== `fixture-${provider}-client-secret`
    )
      return response({ error: 'invalid_grant' }, 400);
    return response({ access_token: `fixture-${provider}-access`, token_type: 'Bearer' });
  }
  if (url === 'https://openidconnect.googleapis.com/v1/userinfo')
    return response({
      sub: 'fixture-google-subject',
      email: 'google-fixture@example.com',
      email_verified: true,
      name: 'Google fixture',
    });
  if (url === 'https://api.github.com/user')
    return response({ id: 987654321, login: 'github-fixture', name: 'GitHub fixture' });
  if (url === 'https://api.github.com/user/emails')
    return response([{ primary: true, verified: true, email: 'github-fixture@example.com' }]);
  if (
    /^https:\/\/(accounts\.google\.com|oauth2\.googleapis\.com|openidconnect\.googleapis\.com|api\.github\.com|github\.com)\//.test(
      url,
    )
  )
    throw new Error('Unexpected OAuth fixture request');
  return nativeFetch(input, init);
};
