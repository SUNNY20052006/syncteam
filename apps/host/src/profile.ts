import 'dotenv/config';

if (!process.env.WEB_ORIGIN && process.env.RENDER_EXTERNAL_URL)
  process.env.WEB_ORIGIN = process.env.RENDER_EXTERNAL_URL;

// Small deployment topology, not a weaker persistence or authorization mode.
const defaults: Record<string, string> = {
  SYNC_VALIDATION_WORKERS: '1',
  // Load the bounded validator before readiness, not during a user's first stroke.
  SYNC_VALIDATION_PREWARM: '1',
  SYNC_VALIDATION_HEAP_MB: '128',
  SYNC_VALIDATION_MAX_BYTES: String(32 * 1024 * 1024),
  SYNC_COMMIT_CONCURRENCY: '2',
  SYNC_BATCH_MESSAGES: '16',
  SYNC_BATCH_DELAY_MS: '250',
  // Give the quota-limited process time to renew its fenced lease during a
  // burst. Failover after an ungraceful stop can take this long.
  SYNC_OWNER_LEASE_MS: process.env.SYNC_INK_PREVIEWS === '1' ? '15000' : '5000',
  // The retained worker is fenced and disposable. Shorter batching remains
  // gated independently by measured CPU/database acceptance.
  SYNC_VALIDATION_CACHE: '1',
  SYNC_ADAPTIVE_BATCHING: '0',
  SYNC_BATCH_NORMAL_MS: '100',
  SYNC_RSS_SOFT_MB: '300',
  SYNC_EVENT_LOOP_RESOLUTION_MS: '50',
  AUTH_PASSWORD_WORKER: '1',
  SYNC_CLIENT_INFLIGHT: '1',
  MAX_ACTIVE_ROOMS: '4',
  MAX_CONNECTIONS_PER_NODE: '16',
  MAX_QUEUED_SOCKET_BYTES: String(8 * 1024 * 1024),
  MAX_CATCHUP_BUFFER_BYTES: String(16 * 1024 * 1024),
  MONGODB_MAX_POOL_SIZE: '10',
  SNAPSHOT_RETENTION: '3',
  CANVAS_ASSET_STORE: 'mongodb',
  CANVAS_ASSET_QUOTA_BYTES: String(64 * 1024 * 1024),
};
for (const [key, value] of Object.entries(defaults)) process.env[key] ??= value;
