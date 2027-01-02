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

`--json` on `check`, `explain`, `audit`, `check --fix`, `doctor` and `policy lint`
carries `schemaVersion: 40`. The number, the documents and their fields are written out
in `SPEC.md`, which is generated from the schemas; the schemas are
`schema/check.schema.json`, `schema/explain.schema.json`,
`schema/audit.schema.json`, `schema/fix.schema.json` and `schema/merge.schema.json`,
and every JSON output is validated against them in the test suite.

Schema 26 adds the `runtimes` array: the runtime floors a tree declares, the date each one
went out of support, and the page that date came from.
Schema 27 adds `suggestion` on a package: when a pin is too new for the minimum age, the
version the range should have asked for. It is printed, never written.
Schema 28 adds `direction` and `downgrade` to a changed package in `diff-lock`, and a
`downgrades` count: a lock bump that lowers a version is its own fact, named and not judged.
Schema 29 adds the `prerelease-only` range status: a range nothing stable satisfies, but a
prerelease would, says so instead of reading as a bare refusal.
Schema 30 adds `drift` on a package: the same name at more than one version in one tree,
with the file that asked for each.
Schema 31 adds the `versions` document: the ledger for a tree - name, asked range, resolved
version, published date and flags - as a shape a consumer can read.
Schema 32 adds `normalisation` to `evidence`: the name as the manifest spelled it, the name as
the registry spells it, and what folding happened between them, or null when the two are the
same. npm folds case and reads underscores as hyphens, PyPI folds case and runs of punctuation,
and crates.io folds nothing because it is case-sensitive.
Schema 33 adds `outages`: the registries that refused enough names in this run to be down, with
the endpoint, the status, the date and how many names were not checked because of it.
Schema 34 adds `throttle`: what a rate limit cost the run - the window the limiter settled on
per host, the retries it declined to send, and the names left unchecked. Null when nothing was
throttled.
Schema 35 adds `registryChanges`: what the registry did between the first and last answer the
archive holds for a name - a version published, versions yanked, a maintainer added or removed, a
package deprecated.
Schema 36 adds `revocations`: the names the archive says were revoked since their first recorded
answer - gone from the registry, or held by it.
Schema 37 adds `replay`: present when a run replayed the archive, with the date the answers
were taken from, the file, how many names it held, and that the verdicts are fact-level.
Schema 38 adds `id` to a package: seven characters of its fingerprint, stable across runs and
machines, short enough to paste into a review comment.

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
slopwright check . --record run.json          # today, online
slopwright check . --replay run.json --json   # tomorrow, anywhere, no network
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

## What schema 4 adds

Schema 3 said the same scan can be replayed. Schema 4 says what the scan knows
about a project, in the shape a team reads it.

- **Policy in the contract.** `summary.privateScoped`, `summary.minAgeDays`,
  `summary.ageJudged`, `summary.ageUnchecked` and each package's `age` mean the
  private scopes and the minimum age are part of the answer, not a side note.
- **Decisions with dates.** `summary.baselineExpired` and each package's
  `baselineExpired` say when an acceptance lapsed, so an expired silence is
  visible in the data and not only in the text.
- **How the run was run.** `summary.jobs` and `summary.windows`, so a run records
  its own shape.
- **Four first-class outputs from one scan.** JSON, SARIF 2.1.0 (`--sarif`), JUnit
  XML (`--junit`) and HTML (`--html`) are all produced from the same findings, and
  the counts agree: `test/formats.js` checks that they do. On a multi-root run
  SARIF gets one run per root and JUnit one suite per root.

## What schema 5 adds

Schema 4 said what the scan knows about a project. Schema 5 says what the tool
knows about a change and about a group of scans.

- **A diff is part of the answer.** `check --json` carries `diff: {ref, added,
  checked}` and `summary.diffSkipped`, so a scan that was limited to what a pull
  request added says so in the data, not only in the text.
- **A merge is a first-class report.** `report --merge --json` has its own schema
  (`schema/merge.schema.json`): `sources`, one summary, and packages that carry
  every root they were found in. Its exit code means what a scan's means.
- **The diagnostics are in the contract too.** `doctor --json`,
  `policy lint --json`, `cache --json` and `benchmark --json` all carry
  `schemaVersion: 5` and a `checks`/`cases` list, so a CI can assert on them.

## The compatibility promise for 5.x

Within 5.x:

- **Nothing is removed.** A field that exists in 5.0.0 stays, with the same name
  and the same meaning, until 6.0.0.
- **Additions are allowed**, and a reader must ignore keys it does not know. The
  schemas say `additionalProperties: false` for writers, not for readers.
- **The exit codes do not change.** 0 clean, 1 a finding at the level `--fail-on`
  names, 2 something could not be checked. A new flag may add a way to choose
  between them (`--fail-on-unknown`), never a third meaning.
- **A verdict never becomes quieter.** A rule may be added or a threshold tuned in
  a minor, and when that happens the changelog says which findings it changes.
- **The replay promise holds.** A run recorded with `--record` replays with
  `--replay` to the same verdicts, reasons, counts and exit code, with no network.

6.0.0 is where a field may be removed or a meaning may change, and it says so in
its changelog.

## What schema 6 adds

Schema 5 said what the tool knows about a change and a group of scans. Schema 6
says what it knows about six ecosystems, and what a run did when the network did
not cooperate.

- **The merged page.** `report --merge ... --html <file>` writes one self-contained
  page for the whole merge: the sources with their package counts, the counts, and
  every finding with its reason and location. It is the same data as the merged JSON,
  in the form a person reads.
- **The policy in force.** `check --json` reports `policyFile`: the shared policy that
  was read, or `null`. A policy file is the same shape as the config and is validated
  the same way, so a policy that parses is a policy the scanner will apply.
- **A lock comparison.** `slopwright diff-lock a.lock b.lock --json` emits
  `schema/diff-lock.schema.json`: the two sides with their format and package count,
  the names added, removed and moved, and a summary whose `jumps` counts the moves
  worth reading. It is a report, not a gate: the exit code is 0 with changes and 2
  when a side cannot be read.
- **The ecosystem list.** `ecosystem` is one of `npm`, `pypi`, `cargo`, `go`,
  `rubygems`, `packagist`, `maven`, `nuget`, in `check --json` and in a merged
  report. Schema 6 shipped with the first six; `maven` (6.1.0) and `nuget` (6.3.0)
  were added to the same list, which is additive and does not change the shape of
  any other field.
- **Two new rules.** `too-new` (a release younger than the policy's minimum) and
  `wrong-ecosystem` (a name that is a package in another ecosystem). Every rule
  has a worked example in `docs/RULES.md`, generated from `data/examples.json`.
- **What a run could not do.** `--timeout` produces names with verdict `unknown`
  and a reason that says they were not reached within the budget, so a run that
  ran out of time is `2`, never `0`. `summary.failOnUnknown` records what the
  project asked an unchecked name to mean.
- **The diagnostics are stable.** `doctor`, `policy lint`, `cache`, `benchmark`
  and `corpus` all carry `schemaVersion: 6` with their `checks`, `cases`, `rows`
  or `findings` list. From 7.0.0 they carry `schemaVersion: 7`; nothing else about
  them changed.

## The compatibility promise for 6.x

Within 6.x:

- **Nothing is removed.** A field that exists in 6.0.0 stays, with the same name
  and the same meaning, until 7.0.0.
- **Additions are allowed**, and a reader must ignore keys it does not know.
- **The exit codes do not change.** 0 clean, 1 a finding at the level `--fail-on`
  names, 2 something could not be checked. `--fail-on-unknown` chooses between 1
  and 2 for an unchecked name; it never invents a third meaning.
- **A verdict never becomes quieter.** A rule may be added or a threshold tuned in
  a minor, and when that happens the changelog says which findings it changes.
- **A new ecosystem is an addition, not a change.** A name that was checked by one
  registry keeps being checked by the same one.
- **The replay promise holds.** A run recorded with `--record` replays with
  `--replay` to the same verdicts, reasons, counts and exit code, with no network.

## What schema 7 adds

Schema 7 says what the tool learned in the 6.x line, without changing the shape of
anything a 6.x reader already reads.

- **Eight ecosystems.** `ecosystem` is one of `npm`, `pypi`, `cargo`, `go`,
  `rubygems`, `packagist`, `maven`, `nuget`, in `check --json` and in a merged report.
- **Provenance.** `evidence.provenance` is `null` unless the run asked
  (`--provenance`), and then `{ status, version, predicateType }`, where `status` is
  `attested`, `none`, `not-checked` or `not-supported`. `summary.provenance` counts
  the four. `--require-provenance` can turn `none` into the `unattested-release`
  warning and `not-checked` into `unknown`.
- **Who can publish it.** `evidence.maintainers` is the record compared against the
  shipped snapshot: `{ recorded, current, added, removed }`, `null` when there was
  nothing to compare. `summary.maintainerChanges` counts the names whose set moved.
- **The policy in force.** `policyFile` names the shared policy that was read, or
  `null`. A policy file is the same shape as the config, validated the same way, and
  wins over the repository's file for every key it sets.
- **A lock comparison.** `slopwright diff-lock a.lock b.lock --json` emits
  `schema/diff-lock.schema.json`: the two sides with their format and package count,
  the names added, removed and moved, and a summary whose `jumps` counts the moves
  worth reading. It is a report, not a gate: exit 0 with changes, 2 when a side
  cannot be read.
- **The merged page.** `report --merge ... --html <file>` writes one self-contained
  page for the whole merge. It is the same data as the merged JSON, in the form a
  person reads.

## The compatibility promise for 7.x

Within 7.x:

- **Nothing is removed.** A field that exists in 7.0.0 stays, with the same name and
  the same meaning, until 8.0.0.
- **Additions are allowed**, and a reader must ignore keys it does not know.
- **The exit codes do not change.** 0 clean, 1 a finding at the level `--fail-on`
  names, 2 something could not be checked.
- **A verdict never becomes quieter.** A rule may be added or a threshold tuned in a
  minor, and when that happens the changelog says which findings it changes.
- **An opt-in stays opt-in.** `--provenance`, `--require-provenance`, `--min-age` and
  a shared policy change verdicts only when a run asks for them.
- **The replay promise holds.** A run recorded with `--record` replays with `--replay`
  to the same verdicts, reasons, counts and exit code, with no network.

## A 6.x reader on a 7.x document

`schemaVersion` is `7`, so a reader that pins the number must accept it. Everything a
6.x reader read is still there with the same name and meaning; the new keys
(`policyFile`, `evidence.provenance`, `evidence.maintainers`,
`summary.maintainerChanges`, `summary.provenance`) are additions, and a reader that
ignores unknown keys needs no change at all.

## What schema 8 adds

Schema 8 puts the private-registry work of the 7.x line into the contract.

- **The registries in force.** `registries.endpoints` is the ecosystem to URL map this
  run used, and is empty when every endpoint was the public one. `registries.feeds` is
  the scopes and names that had their own registry.
- **Where a credential came from, never the credential.** `registries.credentials` is
  `{ ecosystems, source }`: which ecosystems had a token and how it was supplied. The
  token itself is never written to a document, a cache entry or a log line, so a report
  stays safe to attach to an issue.
- **The inventory.** `sbom` is the path of the CycloneDX file this run wrote, or `null`.
- **What a fix covers.** `fix.name` lists the ecosystems a name fix repairs in place,
  and `fix.range` the ecosystems a range fix rewrites. Both are the tested list, not an
  aspiration.

## The compatibility promise for 8.x

Within 8.x:

- **Nothing is removed.** A field that exists in 8.0.0 stays, with the same name and the
  same meaning, until 9.0.0.
- **Additions are allowed**, and a reader must ignore keys it does not know.
- **The exit codes do not change.** 0 clean, 1 a finding at the level `--fail-on` names,
  2 something could not be checked.
- **A verdict never becomes quieter.** A rule may be added or a threshold tuned in a
  minor, and when that happens the changelog says which findings it changes.
- **A secret is never in a document.** No field in any schema this tool writes can carry
  a token, and none ever has.

## A 7.x reader on an 8.x document

`schemaVersion` is `8`. Everything a 7.x reader read is still there with the same name
and meaning; `registries`, `sbom` and `fix` are additions, so a reader that ignores
unknown keys needs no change.

## Schema 10: frozen, and checked

`schemaVersion` is `10`, and this is the number to pin. From 10.0.0 the promise above is
enforced by a command rather than by care: `slopwright contract` runs every command that
writes JSON, validates each document against the schema it ships, and reads the checked-in
documents in `fixtures/contract/` - one per schema version from 3 to 9 - through the current
reader. It exits 1 when the contract and the code disagree.

What is frozen:

- Every field in every schema in `schema/`, with the meaning it has in this document.
- The exit codes above: 0 clean, 1 a finding at the configured level, 2 something could not
  be checked. `2` is never a pass.
- The reader: a document from schema 3, 4, 5, 6, 7, 8 or 9 is accepted by `report --merge`
  and by the current reader, with a run record derived from its own findings where it has
  none.
- The purl shapes in the SBOMs, and the verdict names `block`, `warn`, `ok`, `unknown`.

What is not frozen, and never was: the wording of a `reason`, the layout of the terminal
output, the order of rows in a report, and anything under `data/` that a scan may refresh.

## Schema 9: the run record

`schemaVersion` is `9`. Every report now carries the run it came from:

```json
{
  "run": { "id": "c1448f37ceed30ce", "at": "2026-12-30T08:59:56.715Z", "root": "/work/app", "version": "9.0.0" }
}
```

`id` is 16 hex characters, derived from the findings: each package's ecosystem, name,
verdict, rule and baseline acceptance, sorted, hashed. It does not include the clock, the
path or the wording of a reason, so:

- Two scans of the same tree produce the same `id`, on any machine and at any time.
- A changed verdict, rule or acceptance produces a different `id`. An id that survived a
  change would be worse than no id, because it would look like nothing changed.

`at`, `root` and `version` say where and when the run happened. They are not part of the
identity, and a reader that wants to compare two runs compares `id`.

A merged report has its own `run`, over the merged findings, and an `upgraded` list naming
any input document whose schema this reader had to fill a run record into.

### What a 9 reader accepts

`report --merge` accepts documents written by schema 3 through 9. A document from 6, 7 or
8 has no `run`, so the reader derives one from that document's own packages, using the same
function, and lists the file in `upgraded`. The id it derives is the id a 9 scan of the
same findings would produce, so nothing is invented. A document from a schema the reader
does not know is refused with exit 2 and the range it does know, rather than guessed at.

### What an 8.x reader sees

An 8.x reader that pins `schemaVersion` to 8 will reject a 9 document, which is the point
of the number. Everything else in the document is unchanged: no field was removed and no
meaning moved. The addition is `run`, plus `upgraded` on a merge, plus `runId` on a history
row and on the history record a scan appends.

## Grouping the report

`check --group-by rule|file|owner` arranges the findings under headings instead of one flat
list. It is a way to read the same report, not a different answer: the verdicts, the counts,
the finding ids and the exit code are identical with and without it, and `--json` does not
move. A mode the tool does not have is refused with exit 2 and a sentence, not ignored.

- `rule` names each group by the rule id that fired.
- `file` names each group by the file the finding fires in. A manifest occurrence is the
  declaration, so a finding declared in `package.json` and imported in `src/api/a.js` is
  grouped under `src/api/a.js`, the file a person has to open.
- `owner` names each group by the CODEOWNERS owners of the file the finding fires in.
  CODEOWNERS is read as data from `.github/CODEOWNERS`, `CODEOWNERS` or `docs/CODEOWNERS`,
  in that order, first one found. The last matching rule wins, as it does on GitHub, so a
  specific line after a broad one overrides it. When a finding fires in several places, the
  most specific matching rule decides. With no CODEOWNERS, or no rule that matches, the
  group is `unowned`.

Group headings are ordered by how bad the group is, then by how many findings it holds, then
by name, so two runs of the same tree print the same page.

## The review queue

`review --queue [file]` writes a page of decisions rather than a report of findings: three
columns, **must fix**, **accept** and **ask**, and every entry carries the evidence for the
column it sits in - the finding id, the rule, why it fired, where it fired, and the one thing
to do about it. A finding appears in exactly one column, and the page is byte-identical for
the same input, so it can be reviewed in a diff.

The column follows from what the verdict means. A block is ours to fix. A warning is a
judgement, so somebody accepts it with a reason and an end date, and the entry carries the
exact `slopwright ignore add ... --until` command that would do it. A name nobody could check
is a question, so it asks, and names the CODEOWNERS owner of the file it fires in when there
is one. A warning about how this tree asks for a name - an unreadable or unsatisfiable range -
is a must fix, because the manifest is what is wrong.

`--from <file>` builds the page from a `check --json` document instead of a scan, so a review
can be read without the tree, a registry or a network. A document that is not a check
document is refused with exit 2 and a sentence; an empty page would read as good news.

## Decisions are taken by command

A waiver is a decision, so it is taken by `slopwright ignore add`, which writes the entry with
the reason, the owner and the day it was taken (`decided`), and with `until` and `ticket` when
they are given. The owner is the one named with `--owner`, or the identity git already knows;
when there is neither, the command refuses rather than writing an unsigned decision. The edit
is textual, so comments and every other key in the policy file survive it.

`slopwright decisions [path]` lists every decision a run stands on - waivers, baselines, and
the switches that weaken a run - with the owner and the day. A waiver or baseline carrying no
owner or no date is marked `UNRECORDED`: it was typed into a file rather than taken with the
command, so nothing records who made it. The command says how many there are and exits 1.

## Schema 39: owner routing

Schema 39 adds two fields and moves nothing: `owners` on a package (the CODEOWNERS owners of
the files that asked for that name) and `summary.owners` (a count per owner of the findings
that owner has to fix). Both are absent when the tree has no CODEOWNERS, because then there is
nothing to route by. A name asked for in two owners' files is routed to both, once each; a
manifest occurrence is the declaration rather than the work, so the catch-all rule does not
claim every finding.

Routing never moves a count, a verdict or an exit code. It is a fact about the tree, and it
appears where a person reads it: an `owners:` line in the report and an `- owner:` line on
every entry of `review --queue`.

`ignore add` also takes the tree it writes to - `slopwright ignore add <name> --reason ... [path]`
- so a decision cannot land in whichever directory the shell happened to be in. With no path
it still writes to the working directory, which is what a person inside the tree expects.

## The comment lifecycle

`slopwright comment [path]` writes the body of one pull-request comment, starting with the
marker `<!-- slopwright:comment -->`. A CI step finds the comment carrying that marker and
edits it, so a push updates the comment a reviewer is already reading instead of adding one
more to the pile.

The comment carries the counts and the findings with their ids, their rule and where they
fired. What it does not do is forget: the run keeps a small memory beside the tree
(`.slopwright-comment.json`, moved with `--state`) of what the last comment reported, and a
finding that was reported and is now fixed appears once, struck through, then is gone. That is
why the text shrinks as the work is done, and why a rerun with nothing changed writes the same
bytes rather than a second comment. The comment is written where the tree is; `--out` moves it.

## The digest

`slopwright digest [path]` and `slopwright digest --fleet <file>` print one paragraph: what
changed since the last digest, what needs a person, and what was accepted. It is derived from
the same results the report carries, so its counts are the report's counts, and it names the
CODEOWNERS owners when the trees have them - a lead reads a team name faster than a count.

The last digest is remembered beside the tree, or beside the fleet file, in
`.slopwright-digest.json` (moved with `--state`), so "since last time" means something on the
second run and after. On the first run the paragraph says so instead of inventing a change.

Both this and the comment write a file beside the tree, so `.gitignore` lists
`.slopwright-comment.json`, `slopwright-comment.md` and `.slopwright-digest.json`: a state file
that appears in `git status` is a state file somebody commits by accident.

## The run artefacts in .gitignore

`comment` and `digest` write a state file beside the tree, and a state file is not something a
person commits. In a git tree the command appends a marked block to the tree's `.gitignore`:

```
# slopwright run artefacts (appended by slopwright; edit freely)
.slopwright-comment.json
slopwright-comment.md
.slopwright-digest.json
```

The block is appended and never rewritten. An existing `.gitignore` keeps every byte it had, a
line that is already listed is not added twice, the block is written once and a rerun changes
nothing, and a directory that is not a git repository is left alone. The lines are the tool's
default, not a policy: the marker says they can be edited freely, and editing them is not
undone unless a line is missing entirely.

## The decision deadline

A waiver carries a date, and the date is a deadline rather than a decoration. In the digest a
waiver whose date has passed escalates: the paragraph names it, who took it and when it lapsed,
and its name counts as work again. A live waiver is reported as still standing, with its
earliest end date. Renewing the date is what ends the escalation - nothing else does, and
nothing about it happens quietly.

The first run of `comment` or `digest` in a repository with a committed `.gitignore` appends the
block to that tracked file, so `git status` shows it as modified. That is the intended
behaviour: the change is the user's to review and commit. If the file cannot be written, the
command says so on stderr instead of skipping the block in silence.

## The accepted ledger

An acceptance is a decision, and a decision that lives only in somebody's memory is not
reviewable. `slopwright ledger record [path]` writes each acceptance this tree stands on into
`.slopwright-ledger.json`: the name, who accepted it, the day they did, why, where the decision
is written, and the evidence at the time - the registry that was asked, when it answered and
what the latest version was then.

The ledger is a record, not a mirror. Recording twice adds nothing, and a later policy change
does not rewrite an entry: if a baseline is removed and the name is a finding again, the ledger
still says who accepted it and what was known when they did. A name the tool never asked about
carries no invented evidence; it says so in as many words. `slopwright ledger [path]` reads the
file back as one line per acceptance, or as JSON with `--json`.

## A baseline entry names its ecosystem

A name is matched as `ecosystem:name`, so a baseline entry that names only the package can never
match anything. Such a file is refused rather than loaded: `check --baseline` and
`slopwright decisions --baseline` both stop with exit 2 and the same sentence, naming the file,
the entry and the spelling it wants - `npm:expresss`, which is what `--save-baseline` writes.

Before 26.9.1 the entry loaded and the two commands disagreed: `check` reported the name blocked
and accepted nothing, while `decisions` listed the entry as a decision. A baseline the tool cannot
honour must not load, and the two commands must never describe one file differently.

The validation itself lives in one place, `src/baseline.js`, and every command that reads a
baseline uses it: the shape of the file, an entry that names no ecosystem, and an entry naming an
ecosystem the tool does not read are all refused, by `check` and by `slopwright decisions`, with
the same sentence. One file, one reading - two commands may never describe one baseline
differently.

## Schema 40: the triage document

`slopwright triage [path]` writes one document - `triage.md` beside the tree, or the JSON with
`--json` - holding the queue in its three columns with an owner on every finding, the decisions
the run stands on, and the ledger behind them. Schema 40 pins it in `schema/triage.schema.json`
like every other document this tool writes, so a reader can validate it and a change to it is a
version rather than a surprise.

The queue in the document is built by the same code as `review --queue`, so the page and the
document cannot disagree, and the ledger is read from `.slopwright-ledger.json` rather than copied
into a second shape. The document carries the tree's path and the day it was made; everything else
in it is the record, which is what lets a test compare it against a checked-in expected document.

The queue is a file, and the file is the integration: no ticket creation, no chat integration and
no assignment outside the repository.
