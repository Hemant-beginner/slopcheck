# Performance, measured

Every number here was measured on this machine on 2026-12-30 with the release it
ships in, three runs per case, the middle one reported. Nothing here is
estimated, and the method is written down so anyone can repeat it or contradict
it.

## How it was measured

```bash
# wall time and the child's peak RSS, three runs, middle one taken
python3 - <<'PY'
import subprocess, resource, time, json
t=time.time()
r=subprocess.run(["node","bin/slopwright.js","check","<path>","--offline","--cache","/tmp/c.json","--ci"],
                 capture_output=True)
print(round((time.time()-t)*1000), "ms", resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss//1024, "MB")
PY
```

The tree for the first row is every name in the bundled popular list (625 names)
as a lockfile. The 500-name tree is a generated lockfile. "Live network" is the
same command without `--offline` and with `--refresh`, so every name is asked
about.

## The numbers

| Case | Median | Range | Peak RSS | Exit |
| --- | --- | --- | --- | --- |
| 625 popular names, offline, cold cache | 54 ms | 54-62 ms | 62 MB | 0 |
| 625 popular names, offline, warm cache | 53 ms | 53-56 ms | 62 MB | 0 |
| 500-name lock, offline, cold cache | 54 ms | 53-58 ms | 62 MB | 1 (a fake name in it) |
| `demo-app` (8 files), offline | 58 ms | 57-58 ms | 62 MB | 1 (the broken name is the demo) |
| This repository, offline | 159 ms | 152-159 ms | 70 MB | 1 |
| This repository, live network | 2,648 ms | 2,472-7,901 ms | 167 MB | 1 |

## What these numbers do and do not say

- The offline path is dominated by node starting up: about 50 ms of the 54 ms is
  the runtime, and the scan of 625 names costs the rest. A scan is not the slow
  part; the network is.
- The live-network row is registry latency, not this tool: 2.6 seconds for this
  repository's names, with a 7.9 second worst run when a registry was slow. With
  a warm cache the same scan is the offline row.
- Peak RSS at these sizes is node's baseline (~62 MB), which is why the numbers
  barely move between 8 names and 625. The windowed scan (3.9.0) bounds how many
  registry answers are held at once; it does not make node smaller. **A
  million-name tree has not been measured, and no number is claimed for it.** The
  `--max-names` ceiling refuses a tree past 20,000 names by default rather than
  pretending to scan it.
- The live row's RSS (167 MB) is higher because answers for every name are held
  in the cache before it is written once at the end. That is the known cost of
  writing the cache once instead of on every answer.

## The envelope, in one sentence

Under 200 ms offline for any tree up to the default ceiling on this machine, and
bounded by registry latency online; memory is node's baseline plus a window of
answers, and a tree too big for that is refused rather than attempted.

## The performance envelope

Measured on 2026-12-30 with the release this ships in, three runs per case, the
median reported, on the same machine as the numbers above. The method is the same python
harness: wall time and the child's peak RSS from the shell, so node starting up is
included here.

| Case | Median | Range | Peak RSS | Exit |
| --- | --- | --- | --- | --- |
| 2,000 synthetic names, offline, cold cache | 100 ms | 100-108 ms | 74 MB | 2 |
| 10,000 synthetic names, offline, cold cache | 630 ms | 628-633 ms | 117 MB | 2 |

Both cases pass `--max-lock 0`. The default caps lockfile names at 400, which is right for
a real lockfile with thousands of transitive entries and wrong for a measurement that says
"10,000 names": with the cap in place the 10,000-name case scanned 400 of them.

Exit 2 is correct for both: the names are generated, so nobody could check them, and a
name nobody could check is never a pass. What the numbers measure is the reader, the
deduplication and the report path at scale, not the registry: a live scan of 10,000 names
costs whatever the registry costs, which is why the tool has `--jobs`, a `--timeout`
budget and a windowed scan.

`slopwright benchmark` measures the same shape of case in-process on the machine it runs
on: 10,000 synthetic names, three runs, the middle one reported, plus the popular list and
the repository itself. `test/perf-guard.js` scans 2,000 names and fails past 6 seconds,
about sixty times the measurement, so it catches a change in the shape of the work rather
than a slow afternoon.

## The memory budget

Time has a guard; this is the one for memory, and it is written down so a
monorepo can decide whether a tree will fit before it runs.

| Number | Ceiling | Measured at 15.7.0 |
| --- | --- | --- |
| Bytes per name, beyond the runtime's own heap | 5,000 | 1,251-1,699 (5,000-name lock, default window, across runs) |
| One window of answers, as JSON | 1.0 MB | 0.1 MB (200 names); 1.7 MB at `--jobs 64` (6,400 names) |

Both are measured from the process itself, not estimated. A scan reports them
when `SLOPWRIGHT_MEMORY_PROBE=1` is set:

```bash
SLOPWRIGHT_MEMORY_PROBE=1 slopwright check . --offline --cache /tmp/c.json --ci
# memory: peak 19.0 MB heap, baseline 13.1 MB, 1251 bytes per name over 5000 name(s),
#         window 200 holding 0.1 MB of answers
```

The scan samples its own heap once per window, so the number is what the run
actually held rather than what it was supposed to hold. `test/memory-guard.js`
fails when either ceiling is crossed, and it raises the window on purpose
(`--jobs 64`, a 6,400-name window) to show the guard fails that run: a guard that
cannot fail is a comment.

What this does not say: the ceiling is on the window, not on the whole run. The
verdicts for every name accumulate by design - they are the report - so a tree
past `--max-names` is refused rather than attempted, and a million-name tree has
still not been measured.

## At a hundred thousand names

The scale proof, on the same harness the rest of the suite uses: a generated
lockfile of 100,000 names, offline, cold cache, streamed report.

| Number | Value | Ceiling |
| --- | --- | --- |
| Wall time | 71 s (85 s on a second run, same machine) | 240 s |
| Bytes per name, beyond the runtime's own heap | 270-338 | 5,000 |
| Answers held in one window (800 names) | 0.3 MB | 1.0 MB |
| Packages in the stream | 100,000, every one unchecked offline | exactly 100,000 |

```bash
node -e "…a 100,000-name package-lock.json…"
SLOPWRIGHT_MEMORY_PROBE=1 slopwright check /tmp/scale --offline --cache /tmp/c.json \
  --ci --max-lock 0 --max-names 100000 --timeout 240 --json-stream | wc -l   # 100002
```

Three things make it fit: the scanner works in windows, so only one window of
answers is held at once; `--json-stream` writes each verdict as it lands, so the
report is never assembled as one document; and the manifest record refuses to
carry a file whose extraction is larger than 4 MB, so a lockfile this size is
read again next time rather than duplicated on disk.

What it does not prove: this is one machine, one run, and an offline scan. A live
scan of 100,000 names is bounded by registry latency, which is why the rate is
measured and a budget the tree cannot fit in is refused before the first request.
`test/scale-proof.js` is the guard. It runs a smaller tree (20,000 names) on every
push and asserts what is true on any machine: the memory ceiling, an exact count,
every name present in the streamed report, and a run that completes. **The time is
recorded, not gated**: a wall-clock ceiling measures the runner, and a slow CI box
failed the proof twice while the product was unchanged - once with a fixed ceiling,
and once with a ceiling derived from a calibration on a smaller tree, because the
rate is not linear. The number is printed by the run and written down here, so a
person reading CI sees it and can judge it.

The hundred-thousand-name run is the documented proof and it is opt-in, because it
is the number this page records and not something to run on every push:

```bash
SLOPWRIGHT_SCALE_PROOF=full node test/scale-proof.js
```

`test/json-stream.js` proves the streamed output equals the assembled document
field for field on a smaller tree.
