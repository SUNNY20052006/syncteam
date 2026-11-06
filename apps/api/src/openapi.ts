const error = { description: 'Error envelope: { error: { code, message, requestId } }' };
const json = (properties: Record<string, unknown>, required: string[] = []) => ({
  required: true,
  content: { 'application/json': { schema: { type: 'object', properties, required } } },
});
const text = { type: 'string' };
const role = { type: 'string', enum: ['editor', 'viewer'] };
const op = (summary: string, extra: Record<string, unknown> = {}) => ({
  summary,
  responses: { 200: { description: 'Success' }, 400: error, 401: error, 403: error, 429: error },
  ...extra,
});
const id = { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } };
const credentials = {
  email: { type: 'string', format: 'email' },
  password: { type: 'string', minLength: 10, maxLength: 72 },
};
export const openapi = {
  openapi: '3.0.3',
  info: {
    title: 'SyncTeam API',
    version: '0.1.0',
    description:
      'REST board and session management. Mutating cookie endpoints require the configured Origin header. WebSocket framing is documented in docs/architecture.md.',
  },
  servers: [{ url: '/api/v1' }],
  security: [{ bearerAuth: [] }],
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
  },
  paths: {
    '/auth/register': {
      post: op('Create account and session', {
        security: [],
        requestBody: json({ ...credentials, displayName: { type: 'string', maxLength: 60 } }, [
          'email',
          'password',
          'displayName',
        ]),
        responses: {
          201: { description: 'User, access token and httpOnly refresh cookie' },
          400: error,
          409: error,
        },
      }),
    },
    '/auth/login': {
      post: op('Sign in', { security: [], requestBody: json(credentials, ['email', 'password']) }),
    },
    '/auth/refresh': {
      post: op('Rotate refresh cookie; return user and access token', { security: [] }),
    },
    '/auth/logout': {
      post: op('Revoke refresh family and clear cookie', {
        security: [],
        responses: { 204: { description: 'Signed out' }, 403: error },
      }),
    },
    '/auth/me': { get: op('Read current identity') },
    '/boards': {
      get: op('List accessible boards (50 per page)', {
        parameters: [{ name: 'page', in: 'query', schema: { type: 'integer', minimum: 0 } }],
      }),
      post: op('Create a board', {
        requestBody: json({ title: { type: 'string', minLength: 1, maxLength: 120 } }, ['title']),
        responses: { 201: { description: 'Created board' }, 400: error },
      }),
    },
    '/boards/{id}': {
      parameters: [id],
      get: op('Read a board and role'),
      patch: op('Rename or archive (owner only)', {
        requestBody: json({ title: text, archived: { type: 'boolean' } }),
      }),
      delete: op('Permanently delete (owner only)', {
        responses: { 204: { description: 'Deleted' }, 403: error },
      }),
    },
    '/boards/{id}/members': {
      parameters: [id],
      get: op('List members'),
      post: op('Add or change a member by existing email (owner only)', {
        requestBody: json({ email: { type: 'string', format: 'email' }, role }, ['email', 'role']),
        responses: { 201: { description: 'Member added' }, 403: error, 404: error },
      }),
    },
    '/boards/{id}/members/{userId}': {
      parameters: [id, { name: 'userId', in: 'path', required: true, schema: text }],
      delete: op('Revoke a member (owner only)', {
        responses: { 204: { description: 'Access revoked' }, 403: error },
      }),
    },
    '/boards/{id}/invites': {
      parameters: [id],
      post: op('Create a hashed-at-rest invite, valid 7 days and 20 uses', {
        requestBody: json({ role }, ['role']),
        responses: { 201: { description: 'Invite URL' }, 403: error },
      }),
    },
    '/boards/{id}/invitations': {
      parameters: [id],
      get: op('List pending email invitations (owner only)'),
      post: op(
        'Send an in-app invitation by email, including before signup; grants no access until accepted',
        {
          requestBody: json({ email: { type: 'string', format: 'email' }, role }, [
            'email',
            'role',
          ]),
          responses: {
            201: { description: 'Pending invitation' },
            400: error,
            403: error,
            409: error,
          },
        },
      ),
    },
    '/boards/{id}/invitations/{invitationId}': {
      parameters: [id, { name: 'invitationId', in: 'path', required: true, schema: text }],
      delete: op('Cancel a pending invitation (owner only)', {
        responses: { 204: { description: 'Cancelled' }, 403: error, 404: error },
      }),
    },
    '/invitations': {
      get: op('Read the signed-in user’s pending invitation inbox (latest 50 and total count)'),
    },
    '/invitations/{invitationId}/accept': {
      parameters: [{ name: 'invitationId', in: 'path', required: true, schema: text }],
      post: op('Accept an email-bound invitation; retries do not duplicate or change memberships', {
        responses: { 200: { description: 'Joined board ID' }, 404: error, 409: error, 410: error },
      }),
    },
    '/invitations/{invitationId}/decline': {
      parameters: [{ name: 'invitationId', in: 'path', required: true, schema: text }],
      post: op('Decline an email-bound invitation', {
        responses: { 204: { description: 'Declined' }, 404: error },
      }),
    },
    '/invites/{token}/accept': {
      parameters: [{ name: 'token', in: 'path', required: true, schema: text }],
      post: op('Accept an invite without changing an existing membership'),
    },
    '/boards/{id}/ticket': {
      parameters: [id],
      post: op('Issue a single-use WebSocket ticket, valid 30 seconds'),
    },
    '/boards/{id}/versions': {
      parameters: [id],
      get: op('List the latest 50 checkpoint metadata records; restore is not implemented'),
    },
  },
};
