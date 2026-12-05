import { mkdir, writeFile } from 'node:fs/promises';
const items = [
  ['Active canvases', 'sum(syncteam_active_rooms)', 'short', 'stat'],
  ['Connected canvas sockets', 'sum(syncteam_active_sockets)', 'short', 'stat'],
  ['Durably accepted edits / second', 'sum(rate(syncteam_updates_total[5m]))', 'ops', 'stat'],
  ['Queued socket messages', 'sum(syncteam_pending_messages)', 'short', 'stat'],
  [
    'Coordinator stages: p95',
    'histogram_quantile(0.95,sum by(le,stage)(rate(syncteam_stage_seconds_bucket[5m])))',
    's',
    'timeseries',
  ],
  [
    'Server persist-and-fanout: p95',
    'histogram_quantile(0.95,sum by(le)(rate(syncteam_persist_broadcast_seconds_bucket[5m])))',
    's',
    'timeseries',
  ],
  [
    'Rejected updates / second',
    'sum by(cause)(rate(syncteam_rejections_total[5m]))',
    'ops',
    'timeseries',
  ],
  [
    'Messages per durable batch: p95',
    'histogram_quantile(0.95,sum by(le)(rate(syncteam_batch_messages_bucket[5m])))',
    'short',
    'timeseries',
  ],
  [
    'Application CPU cores',
    'sum by(job)(rate(process_cpu_seconds_total[5m]))',
    'short',
    'timeseries',
  ],
  [
    'Application resident memory',
    'sum by(job)(process_resident_memory_bytes)',
    'bytes',
    'timeseries',
  ],
  [
    'Time since completed backup',
    'time()-max(syncteam_backup_last_success_timestamp_seconds)',
    's',
    'stat',
  ],
  ['Healthy application replicas', 'sum by(job)(up{job=~"syncteam-.*"})', 'short', 'stat'],
];
const panels = items.map(([title, expr, unit, type], index) => ({
  id: index + 1,
  title,
  type,
  datasource: { type: 'prometheus', uid: 'syncteam-prometheus' },
  gridPos: { x: (index % 2) * 12, y: Math.floor(index / 2) * 8, w: 12, h: 8 },
  targets: [{ expr, refId: 'A', legendFormat: '{{stage}}{{cause}}{{job}}' }],
  fieldConfig: { defaults: { unit }, overrides: [] },
  options:
    type === 'stat'
      ? { reduceOptions: { calcs: ['lastNotNull'] }, colorMode: 'value' }
      : { legend: { displayMode: 'list', placement: 'bottom' } },
}));
const dashboard = {
  uid: 'syncteam-overview',
  title: 'SyncTeam operations',
  tags: ['syncteam'],
  schemaVersion: 39,
  version: 1,
  editable: false,
  timezone: 'browser',
  refresh: '15s',
  time: { from: 'now-1h', to: 'now' },
  panels,
  annotations: { list: [] },
};
await mkdir('infra/grafana/dashboards', { recursive: true });
await writeFile(
  'infra/grafana/dashboards/syncteam.json',
  JSON.stringify(dashboard, null, 2) + '\n',
);
