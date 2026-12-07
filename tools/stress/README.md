# Stress tests

Heavy, slow, and not part of `npm test`: run them by hand before a release that touches storage, sync or PDFs.
Only ever against a local server with a throwaway data folder, never a real one.

Accounts `stress0`…`stress5`, password `stresspass-123456`:

```sh
D=$(mktemp -d)
for i in 0 1 2 3 4 5; do echo stresspass-123456 | PAPERY_DATA=$D node server/cli.js user add stress$i --password-stdin; done
```

| Script | What it checks | Run |
|---|---|---|
| `load.mjs` + `probe.mjs` | 6 accounts fill a 120 MB notebook each, then pull and push all at once: server memory, `/healthz` latency (probe runs as its own process, so the load's JSON parsing doesn't skew it), errors | `PAPERY_DATA=$D PORT=18090 PAPERY_PDF_DELAY=0 node server/main.js & node tools/stress/probe.mjs http://127.0.0.1:18090 & node tools/stress/load.mjs http://127.0.0.1:18090 <server pid> 6 120; kill %2` |
| `crash.mjs` | `kill -9` mid-push, mid-compaction, mid-snapshot, 40 times: nothing acknowledged is lost, resent ops are stored once, no temp files stay | `node tools/stress/crash.mjs $PWD $D 40` (starts its own server on 18091) |
| `bomb.py`, `pdfbomb.mjs`, `pdfbomb2.mjs` | PDFs that inflate to 1–2 GB: exports stop at the memory cap, the server stays responsive, failed background builds aren't retried in a loop | `python3 tools/stress/bomb.py <dir>`, then with a server started with `PAPERY_PDF_DELAY=1`: `node tools/stress/pdfbomb.mjs <url> <server pid> <dir>` (4 accounts at once: `pdfbomb2.mjs`) |

Results on 2026-11-28 (8 cores): load peaked at 1.3 GB, `/healthz` ≤ 311 ms, no errors; crash test clean
(~490k ops, torn lines and half-written compactions hit); PDF bombs stopped at 768 MB each, 1.6 GB for two at once.
