# The GitHub Action

`action.yml` at the repository root is a composite action. It runs the CLI with
`--json`, writes a markdown table into the job summary, sets two outputs, and
exits with the CLI's code, so a blocked name fails the job.

## Use it

```yaml
- uses: actions/checkout@v4
- uses: <owner>/slopcheck@v1
  with:
    path: .            # folder to scan, default .
    fail-on: block     # or warn
    args: --offline    # optional, passed to slopcheck check
```

Outputs:

| Output | Meaning |
| --- | --- |
| `blocked` | how many package names were blocked |
| `verdict` | `block`, `ok`, or `error` when the scan itself failed |

## What has been tested, and what has not

Tested here: the CLI the action calls, with the exact arguments the action uses
(`--json`, `--fail-on`, and the exit codes 0/1/2), plus the summary script that
turns that JSON into markdown, text and outputs.

**Not tested:** the action has never run on GitHub, because this repository has
not been pushed. Nothing in it depends on the runner beyond `bash`, `node` and
`$GITHUB_ACTION_PATH`, which are present on `ubuntu-latest`, but treat the first
push as the test.

Check these five things on the first run, in this order:

1. The job appears under Actions with the name "Slopcheck".
2. `fixtures/clean` passes and the job summary shows a table with no blocks.
3. `fixtures/before` fails and the summary names `lodahs` and `reqeusts` with
   file and line.
4. `steps.scan.outputs.blocked` reads `2` on the blocked job.
5. The workflow has read access to the repository contents. The default
   `GITHUB_TOKEN` is enough; the action only reads files.

If a job fails with "composite action not found", the tag is missing: the action
is used as `<owner>/slopcheck@v1`, so the repository needs a `v1` tag, or use
`@main` while testing.

## Why a composite action

It needs no build step, no `dist/` bundle and no dependency install, so what runs
in CI is exactly the code in the repository. A JavaScript action would need
`node24` and a committed bundle; a Docker action would need an image build. For a
tool this small, composite is the smallest thing that can break.
