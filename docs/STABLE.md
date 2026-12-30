# What 1.0.0 promises

From 1.0.0, these do not change without a 2.0.0. Everything not on this page is
free to move in a minor version.

## Commands

```
slopwright check [path]
slopwright explain <name>
slopwright guard -- <command>
slopwright hook install | remove
slopwright init
slopwright update-db [names]
slopwright --version | --help
```

## Flags

`--json`, `--json-file <path>`, `--summary`, `--sarif [file]`, `--html <file>`,
`--github-annotations`, `--no-annotations`, `--fix`, `--dry-run`,
`--fail-on block|warn`, `--changed [ref]`,
`--offline`, `--refresh`, `--cache <path>`, `--max-lock <n>`,
`--registry npm|pypi`, `--no-config`, `--ci`, `--color`, `--no-color`,
`--force`, `--help`, `--version`.

A flag may gain behaviour. It will not be removed, renamed, or start meaning
something else.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | every name is real |
| 1 | something is blocked, or warned with `--fail-on warn` |
| 2 | the scan could not finish: bad path, nothing to scan, names unverified |

Code 2 is the one that matters: it means "not verified", and a build should
never treat it as clean.

## JSON

`schema/check.schema.json` and `schema/explain.schema.json`. Fields may be added
in a minor version; existing fields keep their name, type and meaning.
`summary.blocked`, `summary.warned`, `summary.ok`, `summary.unknown`,
`packages[].name`, `packages[].verdict`, `packages[].rule` and
`packages[].occurrences[]` are the fields to build on.

## Rule ids

`not-on-registry`, `security-holding`, `scope-typo`, `near-name`,
`near-name-two-edits`, `new-and-thin`, `clean`, `unknown`. A new rule may appear;
an existing id will not change meaning.

## Verdicts

`block`, `warn`, `ok`, `unknown`. The rule behind a verdict may be tuned; the
verdict of a name that is on the registry with a real audience will not become
`block`.

## Config

`.slopwrightrc.json` with `ignore`, `ignorePaths`, `failOn`, `offline`, `cache`.
Comments stay allowed. Unknown keys keep being an error.

## The GitHub Action

Inputs `path`, `fail-on`, `max-lock`, `sarif-file`, `annotations`, `args`.
Outputs `blocked`, `warned`, `verdict`, `sarif-file`.

## Registries

npm, PyPI, crates.io and the Go module proxy. A fifth registry is a minor
version, not a breaking one.

## Not covered by this promise

- Which packages are on the popular list, and what the thresholds are. Those are
  tuning, and tuning changes when the world does.
- The wording of a reason, or the layout of the terminal report.
- Anything the tool has never claimed: reading package source, judging quality,
  or replacing an audit.
