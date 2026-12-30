# Changelog

All notable changes to Slopcheck. Dates are IST.

## 0.1.1 - 2026-12-30

Two ways the tool could report success without having looked are closed.

### Fixed

- `slopcheck check <file>` now scans that one file. Before, a file path walked
  nothing and printed "no package names found", which reads as a pass.
- A folder with nothing to scan exits 2 with a message naming what it looked
  for, instead of exiting 0.
- The report header shows the folder you are in. `check .` used to print a blank
  label after `slopcheck`.

### Tests

- Three checks added: a single file is scanned as itself, an empty folder scans
  nothing, and the header names the folder. 17 checks total.

## 0.1.0 - 2026-12-30

First working release, built for hack-mas.

### Added

- `slopcheck check [path]`: reads `package.json`, `requirements*.txt`,
  `constraints*.txt`, `*.py`, and `*.js/.mjs/.cjs/.jsx/.ts/.tsx`, and reports
  every package name with its file and line.
- Five rules: name missing from the registry, name held by npm security,
  one keystroke from a popular package, brand new and thin, and a clean pass.
- Damerau-Levenshtein distance, so a swapped pair of letters counts as one edit.
- `--fix`: rewrites blocked names to the package they probably meant, removes
  duplicate lines it creates in `requirements.txt`, then re-scans.
- `guard -- <command>`: runs the check first and refuses to run the command when
  anything is blocked.
- `--json`, `--summary` (markdown), `--offline`, `--refresh`, `--cache <path>`,
  `--fail-on warn`, `--ci`.
- A 24-hour on-disk cache, serial requests 120ms apart, and one retry on HTTP 429
  that honours `Retry-After`.
- `data/top-npm.json` (625 names above one million weekly downloads) and
  `data/top-pypi.json` (top 1,000 PyPI projects), rebuilt with
  `npm run refresh-names`.
- A composite GitHub Action with `blocked` and `verdict` outputs and a step
  summary, plus a self-test workflow that proves the action fails on a fake name
  and passes on a clean one.
- 30 checks over the distance function, the extractor, the rules, the fix path,
  and a false-positive suite against the real Express source tree.
- `demo-app/` with a reproducible runtime failure and the captured error text.

### Known limits

- The package source code is never read; a real package that turns malicious is
  invisible to this tool.
- PyPI publishes no download counts, so its near-name rule needs a thin package
  (under five files, no project links) before it blocks.
- Scoped npm names are checked but skipped by the bulk downloads endpoint, so
  they fall back to a warning.
- `--fix` only touches names it has a suggestion for.
