# Collaboration latency and Render Free headroom retest

The ordinary drawing target is a peer scene-draw P95 below 200 ms. The busy-session target is below 500 ms. A passing trial also requires every expected peer observation, durable recovery, a rolling one-minute CPU peak of at most 0.080 cores, and peak job memory of at most 400 MB. These gates must pass together.

## Test environment

Three authenticated Chromium contexts performed native pointer input against the compact production build over local HTTPS. A local MongoDB replica set received real journal writes. The 200-object busy trial offered six drag gestures per second over 60 seconds with Draw This Together active and reaction changes offered every two seconds. Ordinary drawing offered four points per second per user during a stroke. The dense trial offered 20 per second per user. P95 is measured at the slower receiving browser, from input to the first Konva scene draw containing the actual point or completed position.

The Windows Job Object requested a 0.1-core equivalent, applied a conservative 0.09-core cycle rate and enforced a 512,000,000-byte memory limit. Resource readings cover the host and its worker threads. Browsers, proxy and database run outside the host job. CPU figures use process CPU time, so short sampled windows can exceed the nominal cycle-based cap. This setup excludes Render scheduling, public network delay and Atlas round trips.

## Rebuilt transport test

Build fingerprint `6b9a888a29ad`. Ordinary drawing measured **429 ms** P95 at the slower peer over 1,512 warm observations, with about 1.24 ms of clock uncertainty. All 1,944 observations including warmup were drawn, all 54 strokes were saved, and no tested point or durable acknowledgement was missing. Warm durable ACK P95 was **2.47 seconds**. Peak rolling one-minute CPU was **0.072 cores**, leaving about **0.028 cores** below the requested limit. Peak job memory was **195 MB**, leaving **317 MB**. The delivery and resource gates passed. The 200 ms latency gate failed.

The matched busy trial measured **547 ms** P95 at the slower peer, with about 0.86 ms of clock uncertainty. All **720** endpoints appeared. The trial had no reconnects, completed 28 reaction writes, acknowledged all 159 transmitted document batches and recovered the final canvas after a host restart. CPU averaged **0.079 cores** and peaked at **0.0806 cores** over one minute. That leaves about **0.019 cores** below the requested limit. Peak job memory was **199 MB**, leaving **313 MB**. The latency gate and the rolling CPU headroom gate both failed.

Pass the Doodle completed six timed turns across three players. All **216** remote points appeared and all six strokes were saved. The slower peer measured **566 ms** P95. Durable ACK P95 was **3.72 seconds**, peak rolling CPU was **0.050 cores**, and peak job memory was **190 MB**. The game completed under the cap and missed the 500 ms latency target.

The transport changes brought the busy trial substantially closer, with complete visual delivery and lower CPU than the prior capped attempts. The rebuilt configuration still falls short of repeatable qualification for ordinary drawing and busy sessions on a Render Free equivalent.

## Earlier trials in this pass

| Capped trial | Slowest peer P95 | Delivery | Peak 60-second CPU | Peak host job memory |
| --- | ---: | --- | ---: | ---: |
| Ordinary ink, first change | 58 ms | All observed and saved | 0.055 cores | 215 MB |
| Ordinary ink, ordered end frames | 125 ms | All observed and saved | 0.065 cores | 199 MB |
| Busy drag and reactions, ordered end frames | 578 ms | All 720 endpoints observed, final positions restored after restart | 0.094 cores | 197 MB |
| Ordinary ink, adaptive dispatch before transport changes | 624 ms | All 1,944 peer points drawn, all 54 strokes saved | 0.089 cores | 187 MB |
| Ordinary ink, repeat of the adaptive build including startup | 311 ms | All 1,296 peer points drawn, all 36 strokes saved | 0.058 cores | 192 MB |
| Busy drag and reactions, adaptive dispatch before transport changes | Gate failed | 143 of 720 endpoints went unobserved, final positions restored after restart | 0.087 cores | 192 MB |
| Busy drag and reactions, repeat of the adaptive build | Gate failed | 24 of 720 endpoints went unobserved, final positions restored after restart | 0.086 cores | 201 MB |
| Dense ink, valid 20 Hz per user | 1,045 ms | All 9,360 peer observations, all 39 strokes saved | 0.083 cores | 200 MB |
| Pass the Doodle, six turns | 3,020 ms | All 216 peer observations, all six strokes saved | 0.046 cores | 196 MB |
| Pass the Doodle, repeat on adaptive build | 569 ms | All 216 peer observations, all six strokes saved | 0.049 cores | 197 MB |
| Four rooms, 16 clients and 2,000 starting objects per room | No measurement | Setup timed out before input | No workload measurement | 239 MB during setup |

The two busy adaptive runs had pooled P95s of 2,133 ms and 1,132 ms among delivered endpoints. Missing endpoints fail the full trial. The timeout value in the raw data is a failed-observation marker. An uncapped run of the same build delivered all 720 endpoints at 128 ms slowest-peer P95, with 0.218 cores average and 0.225 cores rolling one-minute peak. An instrumented run showed prominent socket activity, database driver work and garbage collection. The profiler was used for diagnosis. Its resource results are excluded from the cap comparison.

Merging CRDT updates can replace intermediate object positions with the final position in a single journal batch. Acknowledging every submitted batch and restoring the correct document after restart establishes saved-state correctness for the exercised workload. The separate endpoint test checks what teammates actually saw. The early ordinary runs passed their warm latency and resource gates, and their full-session results included slower startup. They do not establish repeatable performance for the current build.

A supplemental dense-input run drew all 8,640 expected points on remote browsers at 478 ms P95, and MongoDB retained all 36 strokes. The generator fell up to 5.34 seconds behind the intended input schedule, invalidating that run as a 20-Hz-per-user test.

## Verification

`npm run check` passed type checking, lint, 13 deployment configuration tests, 222 tests across 22 files, all workspace builds and client secret scanning. The tests cover ordered completed poses, revocation while previews are pending, game authorization, journal recovery and existing application behavior.

The capped Chromium game suite passed Secret Drawing Reveal with isolated private drawings, Draw This Together with three contributors, and Pass the Doodle with three ten-second turns per player and all nine contributions in the result.

All 11 Playful Canvas browser checks passed, including live reactions, authorized sticker sharing, brush editing, offline replay and round results. The separate capped handoff test passed live spectator drawing, continued drawing after a held stroke crossed the turn boundary, and local recovery after a rejected out-of-turn write.

All seven preview fidelity checks passed on rerun. The first run reached the old 20-second reconnect timeout after the fixture abruptly stopped the host. The restart check now allows the configured owner lease and browser reconnect backoff. The rerun restored the same durable scene in **17.3 seconds** and cleared all temporary previews. The restart timeout change applies only to the test.
