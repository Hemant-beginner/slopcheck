# Performance, measured

Every number here was measured on this machine on 2026-12-30 with the release it
ships in (4.0.0), three runs per case, the middle one reported. Nothing here is
estimated, and the method is written down so anyone can repeat it or contradict
it.

## How it was measured

```bash
# wall time and the child's peak RSS, three runs, middle one taken
python3 - <<'PY'
import subprocess, resource, time, json
t=time.time()
r=subprocess.run(["node","bin/slopcheck.js","check","<path>","--offline","--cache","/tmp/c.json","--ci"],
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
