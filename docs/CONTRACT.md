# The contract

From 2.0.0, what a caller can rely on. This is the promise; the rules themselves
live in `RULES.md`.

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Every name that was checked is real, and no range was impossible. Nothing to do. |
| `1` | At least one finding at the level `--fail-on` names. By default that is a blocked name; `--fail-on warn` also fails on a warning. |
| `2` | Something could not be checked, or the command could not run: an unrecorded name offline, a config that will not load, a baseline that will not read, a path that does not exist, a `--changed` ref that does not resolve. |

`2` is never "clean" and never "broken". It means the tool does not know, and a
CI job that treats it as success is a CI job that will ship a typo.

## The JSON

`--json` on `check`, `explain`, `audit` and `check --fix` carries `schemaVersion: 3`. The schemas are
`schema/check.schema.json` and `schema/explain.schema.json`, and every JSON
output is validated against them in the test suite.

Within a major version:

- A field is never removed and its meaning never changes.
- A new field may be added. `additionalProperties: false` in the schemas means a
  consumer that validates strictly will notice a new field, which is the point:
  bump `schemaVersion` before that happens.
- The wording of `reason` and of the terminal output is not part of the contract.
  Rules and verdicts are; sentences are not.

## Evidence on every verdict

Every package in `check --json` carries `evidence`:

```json
{
  "registry": "npm",
  "name": "bundled",
  "latest": null,
  "downloadsWeekly": null,
  "range": { "spec": "^20.0.0", "status": "unsatisfied", "satisfiedBy": null },
  "policy": null
}
```

`name` is `found`, `missing`, `bundled` (the name is on the shipped popular list,
so no request was needed) or `not-checked`. A verdict of `ok` with
`name: "not-checked"` is not a clean bill of health, and the exit code says so.

## A run you can replay

`--record <file>` saves every registry answer the run used. `--replay <file>`
runs the same scan with the network off and those answers in hand:

```bash
slopcheck check . --record run.json          # today, online
slopcheck check . --replay run.json --json   # tomorrow, anywhere, no network
```

The verdicts, the reasons, the counts and the exit code come out the same. That
is what makes a finding reviewable later: the evidence travels with it, and
nobody has to trust that the registry still says today what it said then.

## What the tool never does

- It never reads package source, so a real package that turns malicious is
  invisible to it.
- It never installs anything, and never runs a lifecycle script.
- It never sends anything anywhere except a registry query for a name or a
  version, and never sends the contents of your files.
