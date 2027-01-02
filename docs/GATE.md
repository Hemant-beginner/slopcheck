# `slopwright gate`

One entry point for a package manager, an editor or an agent. A tree path in, a verdict
document out, three exit codes. Everything the gate knows how to look at is behind it: the
names the tree declares, the pins its lock records, the acceptances the repository has
written down in `.slopwright/allow`, and the fix for every refusal.

```
slopwright gate [path] [--json]
```

## The three exit codes

| code | meaning | what the caller does |
| --- | --- | --- |
| 0 | every name resolves and the lock carries its integrity | proceed |
| 1 | something was refused, and the document names the fix | stop, and fix what it names |
| 2 | the gate could not check | stop: a gate that cannot answer is not a pass |

2 is never "clean" and never "broken". It means nobody could answer - offline, the registry
did not answer inside the budget, or the tree could not be read.

## The document

`--json` writes one object. The fields a caller acts on:

- `verdict`: `pass`, `refuse` or `unknown`.
- `refusals[]`: one per refused name - `name`, `ecosystem`, `rule`, `reason`, the `files`
  that name it, and `fix`.
- `fix`: the same shape `slopwright add --json` writes. `kind` is `rename` when a name one
  keystroke away is the likely intent, with the `to`, the `command` that writes it, and the
  `edits` (file, line, from, to) for a caller that cannot run commands. `kind` is `none`
  when there is no rename to make, with the `why`.
- `unverified[]`: names nobody could check, in the same shape. They are why the exit code
  is 2 rather than 1.
- `lock`: the lock gate's answer for the same tree, when the tree has a lock.
- `counts`: how many names were read, refused and left unchecked.

The schema is `schema/gate.schema.json`.

## What it does not do

No daemon, no proxy, no interception of an install the gate did not start. The gate runs
when something calls it, and says so when it did not run.
