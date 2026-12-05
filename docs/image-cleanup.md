# Safe image cleanup

The Render/Atlas MongoDB image store now runs bounded maintenance one minute after startup and hourly thereafter. Each pass considers at most twenty payloads. The default grace period is thirty days. The 64 MiB total payload quota is unchanged and remains configurable through `CANVAS_ASSET_QUOTA_BYTES`.

An eligible image is either a new upload that was never published/read and has been untouched for the grace period, or an asset belonging to a board permanently deleted before the retention cutoff. Active editor leases defer collection. Current document and retained checkpoint references protect a payload; a transactional board-revision check prevents deletion based on a stale scan. Deletion and quota release commit together, with concurrent collectors and uploads serialized by MongoDB transactions. An accounting inconsistency aborts deletion.

Published references are pinned in the same durable transaction as their journal update, before acknowledgment. Read images are protected too. Deleting an image shape alone does **not** free its payload: local undo and offline replicas have no expiration, so their data remains protected. This is intentionally conservative rather than a promise to reclaim every image absent from the current canvas. Pins and immutable digest identities are included by the existing encrypted database backup's collection enumeration.

After an unpublished upload expires, its digest identity remains. A returning browser can restore the exact original bytes from its local image cache/outbox; another payload cannot take over the same ID. Identity and recovery metadata are bounded to 10,000 IDs per canvas. At that limit, existing assets remain usable/retryable, while new identities/references are rejected without acknowledging or committing the failing change. Browser storage eviction still removes local-only recovery data, as it did before this pass.

Legacy MongoDB rows without collection provenance are not automatically purged from live boards. Filesystem and S3 assets are also retained: their existing deployment lacks the transactional provenance needed for safe automatic deletion. No production data migration or destructive legacy scan was performed.

## Configuration

| Variable                      | Default    | Behavior                                 |
| ----------------------------- | ---------- | ---------------------------------------- |
| `CANVAS_ASSET_GC_ENABLED`     | `1`        | Set `0` to disable automatic maintenance |
| `CANVAS_ASSET_GC_GRACE_DAYS`  | `30`       | Retention, between 1 and 3,650 days      |
| `CANVAS_ASSET_GC_INTERVAL_MS` | `3600000`  | Interval, between one minute and one day |
| `CANVAS_ASSET_QUOTA_BYTES`    | `67108864` | Total MongoDB image payload limit        |

The first delayed pass also runs on a cold-started host that might sleep before the hourly interval. Maintenance requires a replica set and does not prune the canvas journal. Only the new eligible MongoDB assets are affected by enabling it.

From the source workspace, a manual check defaults to a dry run:

```powershell
. .\scripts\env.ps1
node --import tsx scripts\cleanup-images.mjs
# Apply one bounded pass using the same protection rules:
node --import tsx scripts\cleanup-images.mjs --apply
```

Use the configured MongoDB store and inspect the dry-run counts before operator maintenance. Tests use isolated project-local databases and simulated old timestamps; the real project database was not cleaned during implementation.
