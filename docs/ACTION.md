# The GitHub Action

`action.yml` at the repository root is a composite action. It runs the CLI,
annotates the diff, writes a SARIF 2.1.0 file, puts a markdown table in the job
summary, sets four outputs, and exits with the CLI's code, so a blocked name
fails the job.

## Use it

```yaml
- uses: actions/checkout@v4
- uses: <owner>/slopwright@v1
  with:
    path: .                 # folder to scan, default .
    fail-on: block          # or warn
    max-lock: 400           # lockfile-only names to check, 0 = all
    sarif-file: slopwright.sarif   # empty to skip
    annotations: true       # ::error / ::warning lines on the diff
    args: --offline         # optional, passed to slopwright check
```

Outputs:

| Output | Meaning |
| --- | --- |
| `blocked` | how many package names were blocked |
| `warned` | how many were only a warning |
| `verdict` | `block`, `ok`, or `error` when the scan itself failed |
| `sarif-file` | where the SARIF was written, empty when skipped |

## What the pull request shows

Two things, and they are separate on purpose:

- **Annotations**, from `--github-annotations`: `::error file=package.json,line=13,title=slopwright::lodahs: ...`.
  They appear on the diff without any code scanning setup, because they are
  ordinary workflow commands. This is what a reviewer sees first.
- **SARIF**, from `--sarif`: a 2.1.0 document with one result per finding, the
  rule id, the level and the exact file and line. Uploading it needs the
  `github/codeql-action/upload-sarif` step and, on a private repository, code
  scanning. The self-test workflow has the upload commented out with the note.

## What has been tested, and what has not

Tested here, on this machine:

- The action's own shell block, extracted from `action.yml` and run with the
  environment GitHub would give it (`GITHUB_ACTION_PATH`, `RUNNER_TEMP`,
  `GITHUB_OUTPUT`, `GITHUB_STEP_SUMMARY`): a fake name fails the step and sets
  `blocked=2`, `verdict=block`; a clean project passes with `verdict=ok`; a
  missing path sets `verdict=error` and exits 2. `npm test` runs this every time.
- The SARIF document: version, one run, driver name and version, every result's
  rule existing in `driver.rules`, a valid level, a relative URI and a line
  number of at least 1. This is a structural check of the fields SARIF 2.1.0
  requires, not a run through a full JSON Schema validator.
- The annotation format GitHub parses: `::error file=...,line=...,title=...::`.

**Not tested:** the action has never run on GitHub, because this repository has
not been pushed. Nothing depends on the runner beyond `bash`, `node` and the
`GITHUB_*` variables, but treat the first push as the test.

Check these five things on the first run, in this order:

1. The job appears under Actions with the name "Slopwright".
2. `fixtures/clean` passes and the job summary shows a table with no blocks.
3. `fixtures/before` fails, and the Files changed tab shows annotations on
   `package.json` and `requirements.txt`.
4. `steps.scan.outputs.blocked` reads `2` on the blocked job.
5. `slopwright.sarif` is in the workspace after the run, and the commented upload
   step works if you turn on code scanning.

If a job fails with "composite action not found", the tag is missing: the action
is used as `<owner>/slopwright@v1`, so the repository needs a `v1` tag, or use
`@main` while testing.

## Why a composite action

It needs no build step, no `dist/` bundle and no dependency install, so what runs
in CI is exactly the code in the repository. A JavaScript action would need
`node24` and a committed bundle; a Docker action would need an image build. For a
tool this small, composite is the smallest thing that can break.
