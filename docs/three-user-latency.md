# Three-person canvas latency report

Measured on November 11, 2026. This report measures the delay from an actual edit in one browser to the corresponding canvas draw in each teammate's browser. It is a separate measurement from the previous durable acknowledgement benchmark.

## Results

| Server load | Observations | Mean (ms) | Median (ms) | p95 (ms) | p99 (ms) | Slowest (ms) | Missing |
| ----------- | ------------ | --------- | ----------- | -------- | -------- | ------------ | ------- |
| light       | 240          | 821       | 690         | 1,640    | 2,459    | 2,741        | 0       |
| moderate    | 240          | 3,627     | 3,348       | 7,669    | 8,981    | 9,320        | 0       |
| heavy       | 36           | ≥ 14,651  | ≥ 15,353    | ≥ 20,000 | ≥ 20,000 | ≥ 20,000     | 16      |

The mean is the arithmetic average. The median describes the middle observation. The p95 means 95% of measured observations completed within that delay. The slowest number is the maximum observed in this finite test, not a bound on every future session. Percentiles use nearest rank. All displayed times are rounded to milliseconds. A value prefixed with ≥ is a lower bound: a missing observation is assigned only the 20,000 ms deadline, and its true latency can be longer or unknown. A completed-only average would hide these failures, so it is not used in this table. The deadline starts after the UI actions finish, making 20 seconds a conservative lower bound from the input event.

## Traffic definitions

| Scenario | Three-person target canvas | Other users / canvases    | Background traffic                                                                       |
| -------- | -------------------------- | ------------------------- | ---------------------------------------------------------------------------------------- |
| Light    | 3 browser editors          | 4 users on 1 canvas       | 2 edits per second                                                                       |
| Moderate | 3 browser editors          | 100 users on 25 canvases  | 25 edits per second                                                                      |
| Heavy    | 3 browser editors          | 400 users on 100 canvases | 100 edits per second, plus a simultaneous 400-edit burst at the start of the timed phase |

These are chosen test workloads. There is no deployed traffic history from which to infer a typical production average. Total connected users are 7, 103 and 403 respectively. Other canvases start with 50 shapes. Background traffic consists of position updates over real authenticated WebSocket connections; it does not simulate 400 complete browsers or their cursor traffic.

## Recoloring versus drawing

| Load     | Action                 | Observations | Mean (ms) | p95 (ms) | Slowest (ms) | Deadline misses |
| -------- | ---------------------- | ------------ | --------- | -------- | ------------ | --------------- |
| light    | Recolor existing shape | 120          | 793       | 1,583    | 2,741        | 0               |
| light    | Draw rectangle         | 120          | 848       | 1,640    | 2,238        | 0               |
| moderate | Recolor existing shape | 120          | 2,511     | 4,575    | 5,260        | 0               |
| moderate | Draw rectangle         | 120          | 4,742     | 8,586    | 9,320        | 0               |
| heavy    | Recolor existing shape | 18           | ≥ 14,196  | ≥ 20,000 | ≥ 20,000     | 8               |
| heavy    | Draw rectangle         | 18           | ≥ 15,106  | ≥ 20,000 | ≥ 20,000     | 8               |

## Person 1 to person 2

The main table combines all six sender/receiver directions among the three browser users. This subset answers the specific person 1 to person 2 example.

| Load     | Observations | Mean (ms) | p95 (ms) | Slowest (ms) |
| -------- | ------------ | --------- | -------- | ------------ |
| light    | 40           | 766       | 1,537    | 2,459        |
| moderate | 40           | 3,723     | 6,549    | 9,320        |
| heavy    | 6            | ≥ 16,068  | ≥ 20,000 | ≥ 20,000     |

## Run details and load delivery

| Load     | Trial | Mean (ms) | p95 (ms) | Slowest (ms) | Requested background edits/s | Background connections at end | Background ACKs / updates |
| -------- | ----- | --------- | -------- | ------------ | ---------------------------- | ----------------------------- | ------------------------- |
| light    | 1     | 821       | 1,640    | 2,741        | 2.0                          | 4                             | 243 / 243                 |
| moderate | 1     | 3,627     | 7,669    | 9,320        | 25.0                         | 77                            | 5820 / 5865               |
| heavy    | 1     | ≥ 14,651  | ≥ 20,000 | ≥ 20,000     | 103.6                        | 222                           | 7346 / 8530               |

| Load     | Background connections at start → end | STALE_REVISION rejections | Sent updates without ACK after drain | Suppressed attempts after disconnect |
| -------- | ------------------------------------- | ------------------------- | ------------------------------------ | ------------------------------------ |
| light    | 4 → 4                                 | 0                         | 0                                    | 0                                    |
| moderate | 100 → 77                              | 23                        | 45                                   | 293                                  |
| heavy    | 400 → 222                             | 179                       | 1184                                 | 3540                                 |

The moderate and heavy loads did not remain stable at their starting connection counts. The requested edit rate includes attempts after a socket had closed; it is not achieved server throughput. Background protocol clients record errors and do not automatically reconnect. The real browser client does attempt reconnection. The counters show STALE_REVISION rejections and outstanding acknowledgements, not proven database loss. The drain period was up to 120 seconds after stopping new background traffic. The experiment completed; this does not mean the load test passed a responsiveness or reliability target.

The completed light and moderate runs each used 20 rounds, with fresh accounts, databases and browser contexts for each load. An initial heavy run was stopped after repeated 20-second deadline misses. Its partial checkpoint and manual-stop error are retained separately and excluded from this table. A fresh, controlled heavy run used three rounds to capture overload without a prolonged queue buildup. Consequently these are observed test scenarios, not stable population estimates from many independent trials.

In every round all three users recolored their own shape and then each drew a rectangle. Every source action was observed separately in both other browsers. The target canvas grew from 53 to 113 shapes for light/moderate and from 53 to 62 for heavy. The heavy test thus exceeded its render deadlines even with a smaller final canvas. Background rate calculations include the additional heavy-load burst. ACK totals include the five-second background warmup and the measured phase; they exclude the initial state-vector handshake.

## Measurement method

- Production React bundles, two production API processes, two production sync processes, Redis, and an authenticated three-member MongoDB replica set were used behind actual Caddy and Nginx. Browsers connected through TLS at a test hostname, with exact certificate-fingerprint trust and browser-local DNS mapping.
- The start was the source browser's input event for a color change, or its first dragged pointer movement that gives the new rectangle visible dimensions. This includes browser batching, server authorization and persistence, network delivery, document application and canvas drawing.
- The end was Konva's completed scene-draw event, with the expected shape color and geometry in the visible canvas. Final canvas pixels were checked after timing. No canvas readbacks or CPU profiling ran before/during the measured phase. This avoids readback-induced graphics changes and profiler overhead.
- All three reported runs used hardware-accelerated Intel Iris Xe / Direct3D 11 rendering, checked through Chromium's system information. Earlier software-rendering and instrumentation pilots are excluded.
- Browser clocks used performance.timeOrigin plus performance.now on the same machine. Repeated browser-to-driver clock checks, taking the minimum round trip, are retained in the JSON record. This is a canvas-draw measurement; physical monitor refresh and scanout were not measured.

## Delivery and browser diagnostics

| Load     | Local draw mean (ms) | Matched socket samples | Input to socket mean (ms) | Send to socket mean (ms) | Receive to draw mean (ms) |
| -------- | -------------------- | ---------------------- | ------------------------- | ------------------------ | ------------------------- |
| light    | 333                  | 234                    | 499                       | 431                      | 321                       |
| moderate | 257                  | 194                    | 3,641                     | 3,592                    | 67                        |
| heavy    | 72                   | 31                     | 18,148                    | 18,104                   | 22                        |

Socket observations match the binary update payload between a sender and receiver. This diagnostic subset is separate from the complete canvas-draw sample. Send-to-socket includes database work, proxies, transport and the receiving browser's message-queue delay; it must not be labeled pure database or network latency. Local draw includes work in the source browser. Receive-to-draw measures subsequent browser processing and drawing for the matched update.

## Limits and interpretation

All servers, database members, traffic generators and three browsers ran on one Windows computer: 12th Gen Intel(R) Core(TM) i5-1235U, 12 logical CPUs, 15.7 GiB RAM, Node v22.23.4. They share CPU, graphics and storage resources. The machine was not a dedicated hosted performance lab. These are local HTTPS observations, not measured public Internet performance or a hosting capacity guarantee. Remote network conditions, separate client devices, board size and server hardware can change the results.

Heavy-load maximum is the worst observed in the defined workload. Disconnects, outages, arbitrary overload and poor Internet links have no finite latency guarantee. This run does not establish the PRD's intended sub-150-ms edit-to-remote-render performance.

Recorded errors: moderate: Background updates did not all acknowledge within the drain period; moderate: STALE_REVISION; moderate: EDIT_WHILE_CLOSED; heavy: Background updates did not all acknowledge within the drain period; heavy: STALE_REVISION; heavy: EDIT_WHILE_CLOSED. Missing render observations: 16.

## Reproduction and evidence

Initialize PowerShell with <code>. .\scripts\env.ps1</code>, ensure the release builds and workspace production-test tools are present, and run <code>node.exe --import tsx scripts/three-user-latency.mjs</code>. On Windows the benchmark requires a working D3D11 hardware canvas. Then run <code>node.exe scripts/report-three-user-latency.mjs</code>.

The compact record is [three-user-latency-results.json](three-user-latency-results.json). All samples, packet traces, frame intervals and clock checks remain in <code>.cache/three-user-latency/results.json</code>. The log is <code>.cache/three-user-latency-final.log</code>. Tools, test profiles, databases and temporary outputs remain inside <code>D:\SyncTeam</code>. Application behavior was not changed for this measurement.
