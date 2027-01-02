# Changelog

All notable changes to Slopwright. Dates are IST.

> Renamed to Slopwright on 30 December 2026, at version 10.0.1. Entries below this line say
> Slopcheck, which is what the tool was called when they shipped; the history is left as it
> was written rather than rewritten to match the new name.

## 27.0.0 - 2027-01-03

Triage. One command that turns a scan into a queue with owners, decisions and a ledger, as a
single schema-pinned document. Block 17 is complete.

### Added

- **`slopwright triage [path] [--out <file>] [--json]`**: the scan as one document - the queue in
  its three columns with an owner on every finding, the decisions the run stands on, and the
  ledger behind them. `triage.md` beside the tree by default, or the JSON document with `--json`.
- **Schema 40** with `schema/triage.schema.json`: the new document type is pinned like every
  other, so a reader can validate it and a change to it is a version.
- **`test/triage.js`**, which is block 17's proof: a fixture of forty findings across six files
  and two owners, compared byte for byte against the checked-in `test/fixtures/triage-expected.json`,
  then a second run after five fixes that shrinks the queue by exactly five with the decisions
  unchanged, the rendered page, and the schema validation.

### Notes

- The queue in the document and `review --queue` come from the same builder, so the page and the
  document cannot disagree; the ledger is read, not copied into a second format.
- The queue is a file, and the file is the integration: no ticket creation, no chat integration,
  no assignment outside the repository.

## 26.9.2 - 2027-01-03

One file, one reading. The baseline validator moves into `src/baseline.js` and every command that
reads a baseline uses it, so `check` and `decisions` cannot describe one file differently again.

### Fixed

- **`decisions` validates the baseline's shape.** `{"names": "expresss"}`, `{"foo": 1}` and `[]`
  were refused by `check` and loaded quietly by `decisions`, which then reported on a file it
  could not interpret. Both now stop with the same sentence: `"names" must be a list`.
- **An ecosystem the tool does not read is refused.** `php:expresss` accepted nothing and said
  nothing, while `decisions` listed it as a decision. Both now name the ecosystem and list the
  ones the tool does read.
- **`test/baseline-qualified.js`** covers the shape and the unknown ecosystem the same way it
  covers the missing one: the two commands' stderr compared with `strictEqual`, so the agreement
  is pinned rather than promised.

## 26.9.1 - 2027-01-03

A baseline the tool cannot honour does not load quietly.

### Fixed

- **A baseline entry with no ecosystem is refused.** Names are matched as `ecosystem:name`, so
  `{"names": ["expresss"]}` could never match anything - and the tool said two things at once
  about it: `check` reported the name blocked and accepted nothing, while `decisions` listed the
  same entry as a decision. Both commands now refuse the file with the same sentence, naming the
  file, the entry and the spelling it wants (`npm:expresss`, the one `--save-baseline` writes).
- **`test/baseline-qualified.js`** pins the agreement: the bare string, the object form, the two
  commands refusing with one sentence word for word, and the qualified spelling loading in both.

## 26.9.0 - 2027-01-03

The accepted ledger. This is the file an auditor asks for, and the file that makes an
acceptance reviewable rather than folk memory.

### Added

- **`slopwright ledger [path]`**: every accepted finding, each with who accepted it, when, why,
  and the evidence at the time - the registry it was asked, when it answered, what the latest
  version was then. `--json` for the file an auditor reads.
- **`slopwright ledger record [path]`**: records the acceptances this tree stands on, one entry
  per acceptance, keyed by name and the day it was taken, so the same name accepted twice on
  two days is two decisions. Recording twice adds nothing.
- **`test/ledger.js`**: an acceptance recorded with its evidence, a policy change that makes the
  name a finding again while the ledger still explains the original decision byte for byte, and
  a name the tool never asked about recorded with no invented evidence.

### Fixed

- A baseline file lists its names under `names`, and the decisions report read only `accepted`,
  so every baseline was invisible to it. Both spellings are read now.

## 26.8.0 - 2027-01-03

The decision deadline. A waiver whose date has passed escalates in the digest instead of
quietly lapsing.

### Added

- **Expired waivers are escalated in the digest**, by name, by who took them and by the date
  they lapsed: `1 waiver has expired and its name is blocked again: lodahs (@hemant, expired
  2026-12-31)`. An expired waiver that silently becomes a block is a red build nobody
  understands; one that escalates is a conversation. A live waiver is reported as still
  standing, with its earliest end date, rather than lost between the findings.
- **A `.gitignore` that cannot be written is said out loud**: the command still does its job,
  and stderr says the block could not be added and why, so a user with untracked artefacts is
  not left guessing.

### Notes

- 26.7.1 in a repository with a committed `.gitignore` leaves that file modified on the first
  run: the block is appended to a tracked file, so it is the user's to review and commit. That
  is the intended behaviour, and it is now documented in `docs/CONTRACT.md` as well.
- `test/decision-deadline.js` is block 17's fixture: one live waiver and one whose date has
  passed, plus the renewal that ends the escalation.

## 26.7.1 - 2027-01-02

The run artefacts belong in the user's `.gitignore`, not only in ours.

### Fixed

- **`comment` and `digest` now append a marked block** to the tree's `.gitignore` when they
  write a state file into a git tree: `.slopwright-comment.json`, `slopwright-comment.md` and
  `.slopwright-digest.json`. Appended, never rewritten, and written once - an existing file
  keeps every byte it had, a line that is already there is not added twice, and a tree that is
  not a git repository is left alone. 26.7.0 added the lines to this repository's own
  `.gitignore`, which fixed it for us and for nobody else.
- **`test/gitignore-block.js`**: an existing file keeps its lines, the block appears once, a
  rerun changes nothing, a missing file is created, a non-git tree is untouched, and an entry
  already listed is not duplicated.

## 26.7.0 - 2027-01-02

The digest. One paragraph a lead can read, because it is the only part of the output a manager
reads and it did not exist in any form.

### Added

- **`slopwright digest [path]`** and **`slopwright digest --fleet <file>`**: one paragraph saying
  what changed since last time, what needs a person, and what was accepted - with the owners
  carrying the work when the trees have a CODEOWNERS. The numbers are the report's numbers.
- **A memory of the last digest** beside the tree or the fleet file (`.slopwright-digest.json`,
  moved with `--state`), so "since last time" means something on the second run and after.
- **`test/digest.js`**: a two-repository fleet whose paragraph is checked against the report,
  then against a fix and a new finding, plus the state file and the single-tree singular.

### Notes

- The comment and the digest both keep a file beside the tree, so `.gitignore` now lists
  `.slopwright-comment.json`, `slopwright-comment.md` and `.slopwright-digest.json` - a state
  file that shows up in `git status` is a state file somebody commits by accident.
- No schema move; `check --json` is unchanged at schema 39.

## 26.6.0 - 2027-01-02

The comment lifecycle. A bot that appends a comment per push trains everyone to ignore it.

### Added

- **`slopwright comment [path]`**: one pull-request comment body, written behind the marker
  `<!-- slopwright:comment -->` so a CI step finds its own comment and updates it in place.
  The comment carries the counts, the findings with their ids, rules and places, and the
  findings that were reported last time and are fixed now - struck through, once.
- **The memory of what was reported** lives beside the tree (`.slopwright-comment.json`,
  moved with `--state`), so a run knows what the last comment said. A resolved finding appears
  struck through for one run and then is gone, which is what makes the text shrink.
- **`test/comment-lifecycle.js`**: three runs over one tree with findings fixed in between -
  one comment, one marker, and strictly shrinking text - plus the struck-through-once case, a
  rerun that writes the same bytes rather than a second comment, and a clean tree.

### Notes

- The comment is written where the tree is, not where the shell was: `--out` can move it.
- No schema move; `check --json` is unchanged at schema 39.

## 26.5.0 - 2027-01-02

Owner routing. A finding belongs to the owner of the file that asked for the name.

### Added

- **`owners` on every package in `check --json`** (schema 39) and **`summary.owners`**: the
  CODEOWNERS owners of the files that asked for the name, and a count per owner of what that
  owner has to fix. A name imported in two teams' trees is routed to both, once; the manifest
  at the root is the declaration, not the work, so it does not hand everything to the
  catch-all rule. No CODEOWNERS means no field, rather than an empty claim.
- **An `owners:` line in the report**, naming each owner and what it has to fix, and an
  `- owner:` line on every entry in `review --queue`, so the page says who as well as what.
- **`ignore add <name> ... [path]`**: the tree is named rather than assumed, so a decision
  cannot land in whichever directory the shell was in.

### Notes

- Schema 39. The new fields are `owners` on a package and `summary.owners`; nothing was
  removed and no meaning moved, so a 38 reader still reads every other field.
- Routing never moves a count or an exit code: it is a fact about the tree, not a verdict.
- `test/owner-routing.js` is the case block 17 asks for: two owners, two files, one name.

## 26.4.0 - 2027-01-02

Decisions by command. A decision typed into a file by hand is a decision with no record of
who made it.

### Added

- **`slopwright ignore add` now records the owner and the day.** The entry it writes carries
  `reason`, `owner`, `decided` and, when given, `until` and `ticket`. With no `--owner` it
  takes the identity git already knows; with no owner anywhere it refuses, because a waiver
  nobody signed is not a decision.
- **`slopwright decisions [path]`**: every decision a run stands on - waivers, baselines and
  the switches that weaken a run - with the person and the day behind each one. A decision
  that carries neither is marked `UNRECORDED`, the run says how many there are, and it exits 1,
  so a hand-edited policy file is caught rather than counted as normal. `--json` for the record.
- **`test/decision-command.js`**: accepts a finding by command and diffs the policy file the
  command wrote, checks the next run stands on the decision, that comments survive the edit,
  that a duplicate is refused, and that an unsigned decision is refused or reported.

### Notes

- Config entries accept and validate `decided` as a date, alongside `owner`, `ticket` and `run`.
- No schema move; `check --json` is unchanged at schema 38.

## 26.3.0 - 2027-01-02

The review queue. The reviewer's real question is not what fired but what to do.

### Added

- **`review --queue [file]`**: the findings as a page of decisions - three columns, must fix,
  accept and ask - each entry carrying the id a reviewer pastes, its rule, why it fired, where
  it is, and the one thing to do about it. Must fix says what to change, accept carries the
  exact waiver command with a reason and an end date, ask says who to ask (the CODEOWNERS owner
  of the file it fires in).
- **`--from <file>`** with `review --queue`: build the page from a `check --json` document, so a
  review can be read without the tree it came from, a registry or a network. A file that is not
  a check document is refused with exit 2 rather than written as an empty page.
- **`src/queue.js`** and **`test/queue.js`**: a fixture of twenty findings, checked to land one
  per column, with the evidence for its column, and to produce the same page byte for byte.

### Notes

- The column follows from what the verdict means, not from a list of rule ids: a block is ours
  to fix, a warning is a judgement somebody accepts with a reason, an unchecked name is a
  question nobody answered. A warning about how this tree asks for a name (an unreadable or
  unsatisfiable range) is a must fix, not an accept, because the manifest is what is wrong.
- No schema move; `check --json` is unchanged at schema 38.

## 26.2.0 - 2027-01-02

Grouping. A flat list of forty findings is read once and abandoned; the same forty grouped
by the team that owns them are worked.

### Added

- **`--group-by rule|file|owner`** on `check`: the same findings, listed under what owns
  them, each group heading carrying its own counts. The verdicts, the counts, the ids and
  the exit code do not move - only where each finding sits.
- **CODEOWNERS read as data**: `.github/CODEOWNERS`, `CODEOWNERS` or `docs/CODEOWNERS`, in
  that order, the last matching rule winning as it does on GitHub. A finding is owned by the
  owner of the file it fires in, so a manifest at the root does not take a name imported in
  a team's tree. No CODEOWNERS is not a failure: everything is `unowned`, and the report says so.
- **`src/grouping.js`** and **`test/grouping.js`**: a fixture tree with CODEOWNERS and
  findings in three owners' files, plus a broad rule and a rule for a file with no findings.

### Notes

- No schema move. Grouping is a way to read the report, not a different answer, so
  `check --json` is unchanged at schema 38.

## 26.1.0 - 2027-01-02

A quotable finding id. Fingerprints are long by design; a reviewer needs seven characters they
can paste into a comment.

### Added

- **`id`** on every package in `check --json` (schema 38) and at the start of every finding in
  the report: seven characters of the finding's fingerprint, so it is the same across runs and
  machines and never derived from a path, a line or the clock.
- **`test/finding-id.js`**: seven characters of the fingerprint; the same finding is the same id
  in two runs; a different name, rule or ecosystem is a different id; the file a finding sits in
  does not change it; and the report shows the ids the JSON carries.

## 26.0.0 - 2027-01-02

Block 16 complete: answers over time, proved.

`slopwright evidence` is one page per name holding every answer the tool has - when it came,
from where, and what changed between them - and every claim on the page is a field of a row in
the archive.

### Added

- **`slopwright evidence [name] [--all] [--out <file>]`**: the history of a name, or of every name
  the archive holds, as text or as a self-contained page with no scripts and no external assets.
  A name the archive never held is exit 2 with its reason recorded.
- **`fixtures/evidence/week.jsonl` and `week.expected.json`**: a week of recorded answers for
  three names - one quiet, one publishing, one revoked - and the diffs those answers produce.
- **`test/evidence-page.js`**: the week replays to the checked-in expected file exactly; every
  claim on a page maps field by field to a row in the archive, including that a change line
  appears exactly where the archive changed; `--all` covers every name; the written page carries
  no script and no URL that is not a fact from the archive.

## 25.9.0 - 2027-01-02

The evidence budget for time. Each ecosystem states how old an answer may be before the tool
would rather ask again, and why its cap differs from the next one.

### Added

- **`data/freshness.json`**: a cap in hours per ecosystem with the reason - a day for the
  registries that publish continuously, three days for crates.io because it asks callers to be
  gentle, a week for Maven Central and CRAN because a coordinate that exists never stops
  existing, six hours for the GitHub API because it rate limits hard.
- **`src/freshness.js`**: `capFor(ecosystem)` and `ageOf(ecosystem, at)`, with an unstated cap
  saying so rather than passing as a default.
- **`test/freshness.js`**: every ecosystem the endpoint table knows has a cap and a reason; the
  caps differ where the registries differ; on either side of npm's cap and crates.io's; an
  undated answer is unknown rather than fresh.

### Changed

- The archive's warm start uses the ecosystem's cap instead of a flat thirty days, so an answer
  that is fresh for crates.io is not treated as stale because it would be stale for npm.

## 25.8.0 - 2027-01-02

Warm-start honesty. A run that answered from the archive says how old each answer is, per
ecosystem, in the report itself.

### Added

- **The archive as a last-resort answer**: when the cache and the shipped snapshot both miss, the
  newest row the archive holds for a name is used, with its age. The body the judge sees is the
  facts the row kept, so nothing is invented.
- **The age in the sentence**: `real package, from the archive, 41 days old`.
- **One report line per ecosystem**: `answers  npm: 4 from the archive, newest 2 day(s), oldest
  41 day(s)`.
- **`test/warm-start.js`**: two names answered two days and forty-one days ago, offline with an
  empty cache, asserting the sentences, the per-ecosystem line, and that a run with nothing from
  the archive says nothing about ages.

## 25.7.0 - 2027-01-02

Snapshot governance. The snapshot is what every offline user relies on, and it now says who
built it, from which endpoints, on which date, and carries a checksum over its own rows.

### Added

- **`data/snapshot.json`** carries `builder`, `endpoints`, `fetchedAt` and `checksum`: a sha256
  over the rows in a canonical order, so the same rows in another order hash the same.
- **`scripts/snapshot-checksum.js`**: rebuilds the provenance and the checksum from the rows
  that are there. Run it after any change to the snapshot.
- **`test/snapshot-governance.js`**: the provenance is present and every row names its endpoint;
  the checksum is the checksum of the shipped rows; a rebuild in another key order reproduces
  it; a changed row, a removed row, or an added one breaks it.

## 25.6.0 - 2027-01-02

Replay from the archive. Today's scan runs against the answers as they stood on a date, for an
audit that has to be reproducible.

### Added

- **`--replay-archive <date>`** on `check`: every answer is replaced by the last one the archive
  held on that date before the verdicts are counted, so the findings and the counts cannot
  disagree. A name the archive never held is unchecked with `no answer in the archive for
  <date>`, never clean.
- **`replay`** in `check --json` (schema 37) and a line at the top of the report:
  `replay: answers as of 2026-12-05 from <file> (2 name(s) held, fact-level verdicts)`.
- **`test/replay-archive.js`**: one name present on the 5th and gone by the 25th, replayed at
  both dates with the same tree, a name the archive never held, and a malformed date refused.

### Decided

- **A replay's verdicts are fact-level, and it says so.** The archive keeps facts and a hash, not
  bodies - that is what keeps it inside the 25.4.0 budget - so a replay can answer "was it on the
  registry, was it held, was it deprecated, what was its latest version" and cannot answer what a
  body-only rule would ask. Inventing the rest would be inventing the past, which is the opposite
  of what an audit needs.

## 25.5.0 - 2027-01-02

Archive queries. `slopwright archive <name>` prints every answer the tool holds for a name,
oldest first, with the endpoint and the date, and what changed between each pair.

### Added

- **`slopwright archive <name> [--cache <file>]`**: the history of one name from the archive,
  oldest first, with the change between each answer in the same words the diff uses. Exit 0
  when the archive holds answers for the name, 2 when it holds none - an empty history is not
  a clean history.
- **`test/archive-query.js`**: five answers where two differ, asserting the order, the endpoint,
  the dates, that only the two changed answers say so, and that a name the archive never saw
  exits 2 rather than printing nothing.

## 25.4.0 - 2027-01-02

The archive's size discipline. An archive nobody bounds is a file somebody deletes, which is
worse than one that was never made.

### Added

- **A documented budget**: `BYTES_PER_ANSWER = 320` in `src/answers.js`, with the suite holding
  a year of real answers under it.
- **Compaction** that keeps the first and last answer of each month for every name, and always
  keeps the first and last answer of a name's whole story - the two a diff and a revocation
  read. It writes a new file and renames it, so a crash leaves the old archive rather than half
  of a new one.
- **`--compact-answers`** on `check`: off by default, because nothing rewrites the archive
  unless it is asked to, and it prints what it kept and dropped.
- **`test/archive-size.js`**: a year of answers (twelve months, three names, 144 rows), the
  budget assertion, the compaction invariants month by month, and a scan that leaves the file
  alone unless the flag is given.

## 25.3.0 - 2027-01-02

Revocation. A name that was clean and is now held or gone is the one change where yesterday's
clean answer is the thing that hurts, and the archive is the only place that knows it.

### Added

- **`revocations`** in `check --json` (schema 36) and a section at the top of the report,
  above the findings: each name the archive says left the registry (`gone`) or was taken over
  by it (`held`), with the date of the answer that showed it.
- **`test/revocations.js`**: three names clean a week ago, one still fine, one gone, one held
  today. The revoked two are named first and the fine one is not named at all.

### Changed

- The diff reads the status before the facts: a name that left the registry has no body left
  to compare, and the case where the facts are missing is exactly the case where the answer
  stopped existing. Without that, a 404 diffed against a packument produced nothing.

## 25.2.0 - 2027-01-02

Answer diffs. What changed at the registry between two scans, derived from the archive rather
than from a fresh fetch.

### Added

- **The archive now keeps facts, not only a hash**: each row carries the latest version, the
  version count, the maintainers, a deprecation flag and a yanked flag when the body has them.
  A hash can say something moved; only the facts can say what.
- **`--registry-changes`** on `check`: a section before the findings naming each name whose
  registry facts moved since its first recorded answer - published, versions yanked, maintainer
  added or removed, deprecated - and `registryChanges` in `check --json` (schema 35).
- **`test/answer-diffs.js`**: answers a week apart producing each kind of change, a pair that
  produces none, and a row written before the facts existed reported as unknown rather than as
  "nothing changed".

## 25.1.0 - 2027-01-02

An append-only store of what the registries answered. The cache saves a request; this file is
evidence, and the two never share rules.

### Added

- **`src/answers.js`**: one line per answer - name, ecosystem, endpoint, status, a hash of the
  body and the time - appended to `<cache>.answers.jsonl`, or `.slopwright/answers.jsonl` when
  a run has no cache file. Nothing is rewritten, nothing is deleted, and nothing expires by
  the cache's rules.
- **`test/answers-store.js`**: two runs of one tree produce one line per answer (the packument
  and the download count are two answers), the first run's lines are byte-identical after the
  second, the same body hashes the same whatever order its keys arrived in, a changed answer
  is a new line with a new hash, and a cache hit adds nothing because a cached answer is not
  something a registry said.

### Decided

- **Hackage and Julia indexes are not fetched.** `slopwright registry` proved 14 of 16
  ecosystems live; those two have no per-name JSON API and the tool reads a local index
  (`.slopwright/hackage-index.txt`, `.slopwright/julia-registry.json`). Fetching them is not a
  request but a download and an unpack - Hackage ships a tar.gz index and the Julia General
  registry is a tree of files - so a name check would turn into a silent multi-megabyte
  transfer with no tar reader and no size policy behind it. Refusing, with a message naming the
  missing index and the flag that supplies it, is the honest behaviour; provisioning is its own
  version with its own proof, not a line added to a scan.

## 25.0.0 - 2027-01-02

Block 15 complete: the registry edge, proved.

`slopwright registry` shows, for every ecosystem, what the endpoint answered, what the tool
understood, and what it would do with that answer - the three things this block has been
about since 24.1.0, on one screen.

### Added

- **`slopwright registry [ecosystem] [--name <name>]`**: asks each ecosystem's endpoint for a
  known name and prints the endpoint, the status, what was understood (`found`, `not on this
  registry`, or nothing when the registry did not answer about the name) and the sentence the
  tool would use. Exits 2 when any endpoint failed to answer about the name, 0 when every
  answer was an answer.
- **`test/registry-command.js`**: a stand-in answering 200, 404, 401, 429 and 500 in npm's
  shape, plus 200 in PyPI's and crates.io's, asserting the status, what was understood, the
  sentence, and the exit for each.
- **`test/registry-live.js`**: the same command against the real endpoints, gated behind
  `SLOPWRIGHT_LIVE=1`, recording the answers beside what was expected when
  `SLOPWRIGHT_RECORD=1`.

### Changed

- The command reads `data/endpoints.json` for what to ask and honours `--registry` for where
  to ask it, so a mirror or a stand-in is pointed at the same way here as for a scan.

## 24.9.0 - 2027-01-02

Snapshot provenance. An offline answer is only as good as its date, and the shipped snapshot
now says where each answer came from and when.

### Added

- **Per-row provenance** in `data/snapshot.json`: every row names the endpoint it came from
  and the day it was fetched, and the file carries its own `fetchedAt`. A row written before
  this version falls back to the file's date; a row with no date at all is unknown, not fresh.
- **`Snapshot.provenance(key)`** and one stated threshold, `STALE_DAYS = 30`.
- **`test/snapshot-provenance.js`**: the shipped snapshot is checked row by row; a fresh
  snapshot answers plainly; a snapshot 60 days old says `, from a snapshot 60 days old - the
  registry may have moved since` in the verdict's own sentence; the verdict itself does not
  change, because the record still says what it says.

### Changed

- The offline path carries the row's age with the answer, and the judge adds the sentence. A
  shipped record is no longer presented as today's fact.

## 24.8.0 - 2027-01-02

The endpoint table. Every endpoint the tool calls lives in one data file, with what it
serves and where that is documented, so a stale one is visible in a diff.

### Added

- **`data/endpoints.json`**: 18 endpoints, each with its base URL, the ecosystem whose
  `--registry` mirror moves it, what it serves, and the page that documents it.
- **`test/endpoints.js`** (offline): every entry is documented and says what it serves; every
  endpoint name `src/` reaches for appears in the table; and removing an entry, or an entry's
  documentation, fails the check - the block's own verification, run as a test rather than
  described in a note.
- **`test/endpoints-live.js`**: every endpoint answers, gated behind `SLOPWRIGHT_LIVE=1`
  because the suite is offline by default. A 401 or a 404 is an answer; a 5xx or no answer is
  an endpoint that has gone stale.

### Changed

- `src/registry.js` derives `DEFAULT_ENDPOINTS` and `ECOSYSTEM_ENDPOINTS` from the data file
  instead of carrying its own copy. A reader that appends a path - a version, `/owners`,
  `-/npm/v1/keys` - still appends to the base, so the suffix stays where the request is built.

## 24.7.0 - 2027-01-02

Auth without leaking. A 401 names the feed and never the token, and the suite now proves
that for every format the tool writes.

### Added

- **`test/token-leak.js`**: a private feed that refuses every request with 401, with a token
  in `SLOPWRIGHT_NPM_TOKEN`. The suite runs the check command in every output format it has -
  the human report, `--json`, `--sarif`, `--format gitlab`, `--junit`, `--html` - plus the
  cache file, and fails if the token appears in any of them. It also proves the token did
  reach the wire, as a header, which is the only place it belongs.

### Changed

- The 401 sentence names the feed's endpoint and says nothing about the credential's value:
  `npm refused the credentials this run offered (HTTP 401) at <endpoint>, so nothing was
  checked`. That wording arrived in 24.1.0; this version is the test that keeps it true for
  every format rather than only the one that was looked at.

## 24.6.0 - 2027-01-02

Rate limits as a state. Throttling already backed off; what it did not do was tell a person
how much of the answer it cost.

### Added

- **`throttle`** in `check --json` (schema 34): the window the limiter settled on per host
  (spacing, requests, throttled answers), the retries it declined to send because the budget
  was spent, and the names left unchecked. Null when nothing was throttled, so a quiet run
  carries no line about a thing that did not happen.
- **One report line**: `throttled  <host> spaced requests 800ms apart - 4 retries not sent,
  3 name(s) not checked`.
- **`test/throttle-state.js`**: a stand-in registry that answers ten requests and then 429s
  forever. The window widens, the throttled answers and the unchecked names are counted, the
  report carries one line with all three facts, and the exit is 2.

### Changed

- `Limiter.decline()` counts the retries a spent budget never sent. Those requests are a cost
  of the throttle, and they were invisible: only the refusals that came back were counted.

## 24.5.0 - 2027-01-02

Outages. A registry that refuses everything is a fact about the run, and the run now says
it once at the top instead of leaving a reader to count unchecked names.

### Added

- **`outages`** in `check --json` (schema 33): every registry that refused three or more
  names in one run, with its endpoint, ecosystem, status, HTTP status, the date and how
  many names were not checked. One refused name stays a refusal; three on one endpoint is
  an outage, and the difference is the point.
- **The report's first line** names the outage: `registry outage  <endpoint> answered HTTP
  500 on 2027-01-02 - 4 name(s) were not checked`. A run in an outage never reads as clean:
  the names stay unchecked in the counts and the exit stays 2.
- **`test/outage.js`**: a stand-in registry that refuses every request. The document
  carries the outage with endpoint, status, date and count; the human report's first line
  names it; a single refused name is not an outage; and the exit is 2 in both cases.

## 24.4.0 - 2027-01-02

Mirror divergence. Two mirrors for one ecosystem are two sources of truth, and the run
now asks both instead of trusting the one its hash chose.

### Added

- **`mirror-divergence`** (warn, npm): when the next live mirror answers differently for
  the same name, the finding names both endpoints and both answers, so a team behind a
  proxy can see that their two registries disagree instead of finding out from a build.
- **`test/mirror-divergence.js`**: two stand-in mirrors, one current and one stale. The
  stale pair produces the warning with both endpoints and both versions in the sentence;
  an agreeing pair produces no finding at all.

### Changed

- `Registry.compareMirrors` asks the first live alternate for the same name after the
  primary answer and keeps both answers when they differ. A mirror that already failed this
  run is not asked again, and an agreeing pair costs the comparison and nothing else.
- The comparison rides on the answer through `normalise`, which used to rebuild the answer
  from status and body and would have dropped it.

## 24.3.0 - 2027-01-02

Scoped and namespaced names. A name is not a string: it is a name in a scheme, and a
suggestion now comes from the same scheme or not at all.

### Added

- **`src/scheme.js`**: `parseName` reads the scheme out of a name - npm scope
  (`@scope/pkg`), NuGet dotted id, Maven coordinate (`groupId:artifactId`), Go module path
  (`host/path`) or a plain name - and `comparable` decides whether two names are the same
  kind of name in the same namespace. A scope, a groupId and a host are identities: a
  suggestion never crosses them, so a Maven artifact is never offered for a Go module.
- **`test/scheme.js`**: a fixture per scheme whose near name must be drawn from the same
  scheme, including cases where a name in another scheme is closer or far more popular,
  and the negatives: a scoped name is not corrected to a bare name, a coordinate is not
  corrected to a plain name, a module path is not corrected to a plain name.

### Changed

- `nearest()` in `src/distance.js` measures the part of the name a person mistypes - the
  local name, the artifact, the trailing path - instead of the whole string including the
  scope, group or host. Namespaces compare without case, because NuGet ids are
  case-insensitive and npm scopes are lowercased by the registry.
- A dot is not an identity: a dotted id and a plain name may still correct each other,
  because npm carries `lodash.debounce` as an ordinary name and somebody types
  `lodashdebounce`. `test/segmentation.js` keeps that case honest.

## 24.2.0 - 2027-01-02

Name normalisation. Each registry has its own rules for what counts as the same name,
and the tool now asks in the registry's spelling instead of the manifest's.

### Added

- **`src/namefold.js`**: `foldName(ecosystem, name)` returns the name a registry would
  look up and what folding happened to get there. npm folds case and reads underscores as
  hyphens; PyPI folds case and runs of `-_.` to one hyphen (PEP 503); crates.io folds
  nothing, because it is case-sensitive and `Foo` and `foo` are two crates.
- **`evidence.normalisation`** on every package in `check --json`: `{ from, to, applied }`
  when the manifest's spelling is not the registry's, and null when they agree. Schema 32.
- **`test/name-fold.js`**: a stand-in registry records what it was asked, so the fold is
  proved on the wire. npm's `Left_Pad` is asked as `left-pad` and the evidence says so;
  PyPI's `Foo..Bar__Baz` is asked as `foo-bar-baz`; the two crates `Foo` and `foo` are
  asked separately and neither claims a fold.

### Changed

- Every npm and PyPI lookup folds before it builds its URL and its cache key, including
  version, attestation, public-registry and download-count lookups, so two spellings of
  one name share one answer and one cache entry.

## 24.1.0 - 2027-01-02

Status codes as facts. A registry that says no and a registry that says nothing are
different answers, and now they are different findings.

### Added

- **`src/status.js`**: one table of what an HTTP status may mean. 404 is the registry
  saying it does not have the name, and it is the only status that may become
  not-on-registry. 401 is about the credentials this run offered, 403 is a refusal to
  answer, 429 is throttling, 5xx is the registry failing, and no answer at all is a
  registry that did not answer. Each carries its own outcome, its own meaning and its
  own sentence.
- **`test/status-facts.js`**: a stand-in registry answers 404, 401, 403, 500 and 429 for
  the same name. The suite asserts that 404 alone becomes not-on-registry, that the other
  four are unchecked rather than blocked, that each has a sentence no other status uses,
  and that none of them claims the name is missing or suggests a spelling. A run that
  nobody answered for still exits 2.

### Changed

- The refusal sentence is the status's own: `npm refused the credentials this run offered
  (HTTP 401) at <endpoint>, so nothing was checked - the registry asked for credentials
  and did not accept the ones it was given`. The two suite fixtures that pinned the old
  wording (`test/refused-feed.js`, `test/swift.js`) pin the new one.

## 24.0.0 - 2027-01-02

Fleets: many repositories, one answer. Block 14 complete.

### Added

- **`test/fleet-proof.js`**: block 14's proof, on the corpus arranged as five roots rather than on a
  hand-made fixture. Three checks, the three the block names: the merged verdict equals the worst
  root (computed from the same document, not assumed); removing the root that carries the merged
  verdict changes the verdict; and the index matches the run root for root, verdicts and counts.
- The five roots are chosen from the corpus at run time - the worst root plus four strictly better
  ones - so the proof keeps working when the corpus grows or a project's verdict changes.

### Fixed

- **The golden documents no longer go stale at midnight.** `src/rules.js` has a `now()` that
  returns the instant named by `SLOPWRIGHT_NOW` when it is set, and `daysSince()` reads it;
  `scripts/golden-documents.js` and `test/golden-documents.js` both pin `2027-01-02T00:00:00Z`. The
  relative day count stays in the document - a reader still sees "2,594 days ago" - but it is now a
  function of a pinned instant rather than of what day the suite happens to run. This is why the
  suite could go red with no code change.

## 23.9.0 - 2027-01-02

The fleet index.

### Added

- **`fleet --scan --index <file>`**: the estate as a file - every root, its verdict, the day it was
  checked, its counts, and the reason when a root could not be scanned. This is the artifact a lead
  opens, and it is a file in a repository like everything else here: no server, no dashboard.
- Regenerating it from the same inputs produces the same file apart from the timestamp, which is
  what makes it reviewable in a diff. `test/fleet.js` asserts exactly that.
- The index is written after the verdict is known, so the file's `verdict` is the fleet's, not a
  root's.

## 23.8.0 - 2027-01-02

The scheduled fleet run.

### Added

- **`fleet --scan --monitor`**: one monitor state per root, kept under `.slopwright-fleet-state`
  beside the fleet file, and one digest that names only the roots with something new. A monitor
  per repository is forty jobs and forty emails; this is one run.
- Quiet means quiet: when nothing is new in any root the run prints nothing and exits 0. When
  something is new it prints the digest and exits 1, so a scheduler can act on it.
- `--json` carries the same per root (`new`, `resolved`, and the new findings), with a `quiet`
  flag.
- `test/fleet.js`: two roots, one with a finding and one without; the digest names only the first,
  the second run is silent, and a new finding later names only the root it appeared in.

### Fixed

- **test/watch.js is deterministic now.** It gave the watcher eight seconds to print its first
  line, so under a loaded suite a node start plus a full scan could take longer than that and the
  test failed for the machine's speed rather than the watcher's behaviour. The wait now ends when
  the child exits (the real failure) or when the line arrives; the clock is only a guard against a
  hang. This is the flake that has cost a re-run on three proofs today.

## 23.7.0 - 2027-01-02

Fleet policy resolution.

### Added

- **`policy lint --fleet <file>`**: every root of a fleet, linted against the policy it actually
  runs with, with the layers printed - which files were read, and the settings they resolve to
  (minAgeDays, failOn, ignores, scopes, rule overrides). A root that names no policy of its own
  runs under the fleet's, and the lint says so by printing the fleet policy's settings for it.
  Inheritance that cannot be printed is inheritance nobody trusts.
- A root that is not there is reported as `cannot be read` rather than linted as an empty tree.
- `--json` prints the same per root; the exit code is the worst root's.
- `test/fleet.js`: a fleet policy setting failOn and minAgeDays, a root override turning both off
  and switching a rule off, and a lint output that shows both layers for both roots.

## 23.6.0 - 2027-01-02

Per-root budgets.

### Added

- **A budget and a name cap per root** in the fleet file: `{ "path": "apps/web", "budget": 30,
  "maxNames": 500 }`. A shared budget lets one huge root starve the rest, and the report then
  blames the wrong repository.
- What a root did not reach is said **for that root**: the row carries its unchecked count and the
  words "not reached in this root", and a root whose own cap refused the scan outright is reported
  as `unknown` with the reason rather than as clean. Silence from a root that never ran is the
  worst reading of a fleet.
- The fleet listing shows each root's budget and cap beside its policy.
- `test/fleet.js`: a root capped at one name that refuses its own scan while the other root
  finishes, and the reason printed for that root only.

## 23.5.0 - 2027-01-02

Cross-root reuse.

### Added

- **A name several roots ask for is one line, not one per root.** `fleet --scan` prints an
  `across the fleet:` block listing each shared name once with every root that asks for it, and
  the verdict is the worst of them - a name that is blocked anywhere is not clean. The JSON
  carries the same list under `shared`.
- A name that only one root asks for is not "shared" and stays in that root's table; the block is
  for the names a fleet has to look at once.
- `test/fleet.js`: the same name in two roots listed once with both locations, and the same name
  clean in two roots and blocked in the third with the shared verdict at block.

## 23.4.0 - 2027-01-02

A shared baseline.

### Added

- **A fleet baseline**: one file for the whole fleet, where every entry names the root it was
  accepted in. `fleet --scan --baseline <file>` hands each root only its own entries, so a name
  accepted in one root still blocks in another - two roots that share a name do not share a reason.
- `fleet --scan --save-baseline <file>` writes one entry per (root, name), and refuses while any
  root could not be scanned: a baseline saved over a root nobody checked accepts whatever it would
  have found.
- An entry for a root the fleet does not name is reported on stderr rather than silently ignored -
  it is either a typo or a root that has left the fleet, and both are worth a line.
- `test/fleet.js`: the same name blocking in two roots, saved once per root, accepted in one and
  still blocking in the other, plus the unknown-root line and the refusal to save over a missing
  root.

## 23.3.0 - 2027-01-02

The fleet report.

### Added

- **`slopwright fleet --scan --html <file>`**: one page for the whole fleet. The merged verdict and
  the counts at the top - the organisation's question - then a section per root with that root's
  findings, for whoever owns it.
- The root selector needs no script: each root is a `<details>` element with its verdict and
  counts in the summary line, which is a selector every browser already implements. The page holds
  no `<script>`, no stylesheet link and no external asset of any kind - the CSS is inline.
- A root that is not there, or could not be checked, is shown rather than dropped: a page that
  hides the root nobody could check is the page that hides the problem.
- `test/fleet-report.js`: the page read at both levels, no script and no external asset, and a
  missing root still named.

## 23.2.0 - 2027-01-02

The fleet scan.

### Added

- **`slopwright fleet --scan [file]`**: one process scans every root the fleet names, keeps the
  results apart, and answers the organisation's question once - are we clean, and where are we
  not. A table per root with its counts and its first few findings, then the merged verdict.
- The merged verdict is the **worst** root's, and `unknown` outranks `ok`: a root nobody could
  check is not a clean root. Exit codes follow the verdict - 0 clean or warned, 1 blocked, 2
  unknown or a root that is not there.
- A root that names its own policy is scanned under it; one that names none is scanned under the
  fleet's policy.
- `test/fleet.js` grew the scan: three roots where one names a package nothing knows, and the
  fleet is not called ok because the other two are.

## 23.1.0 - 2027-01-02

A fleet file.

### Added

- **`.slopwright-fleet.json`** and **`slopwright fleet [file]`**: the roots a fleet covers, in a
  file that can be reviewed instead of a list of paths in a shell script. A root may name the
  policy it runs under; a root that names none inherits the fleet's own `policy`. `--json` prints
  the same list as a document.
- The reader refuses a file that is not a fleet, and says why: not JSON, no `roots`, a root with
  no `path`, the same root named twice, a `policy` that is not a path. A root that is not there is
  named `missing` and the command exits 2 - a fleet that silently drops a root is worse than one
  that says which line is wrong.
- `test/fleet.js`: five roots with two carrying their own policy, inheritance from a fleet policy,
  the refusals, and a missing root.

## 23.0.0 - 2027-01-02

The version axis, complete. Block 13 done.

### Changed

- **Three facts became findings, and that changes verdicts.** A tree that was clean yesterday can
  warn today, which is what a major version is for: `end-of-life-runtime` (a runtime floor past
  the date its maintainers gave), `drift` (one package at more than one version in one tree) and
  `downgrade` (a lock resolving below what the manifest asks for) are rule ids now, each with its
  own sentence and each raisable to a block like any other rule. They only fire on a name that is
  otherwise clean: a bigger finding keeps its own rule.

### Added

- **`slopwright versions [path]`**: the ledger for a tree as a schema-pinned document - one row per
  name with the asked range, the resolved version, the published date, the flags that apply and
  the rule, plus a summary of rows, drifted names, end-of-life runtimes and downgrades. Text mode
  prints the table `--ledger` prints; `--json` prints the document.
- The lock readers now record what a lock resolves a name to (`lockedVersion`), kept apart from the
  manifest's pin: the manifest is still the version that gets checked, and the lock is what a
  downgrade is measured against.
- `test/versions.js`: the document against its schema, the four columns on every row, and a
  fixture per hazard - drift, downgrade, end-of-life - each asserting its own rule id and
  sentence.

### Notes

- Schema 31 for the `versions` document.
- The block proof asked for one fixture per hazard with its own rule id; yanked, prerelease-only
  and too-new already had theirs, so the work here was the three that did not.

## 22.9.0 - 2027-01-02

The version ledger.

### Added

- **`--ledger`** on `check`: the whole tree as one table - name, asked range, resolved version,
  published date, and the flags that apply (dev, drift with its count, the finding's rule, and the
  version to try when there is one). It is the page a person reads before an upgrade, and every
  column is a fact the run already has: no extra request and no judgement.
- `test/ledger.js`: the table's columns against a recorded answer, the flags column carrying drift
  and dev, and the refusal below.

### Changed

- `--ledger` with `--json` is refused with a sentence rather than one silently winning: the table
  is for a person, and the document already carries every column it prints.
- The ledger is a view over the check document, not a second document. `slopwright versions`, the
  ledger as a schema-pinned document, is 23.0.0's job.

## 22.8.0 - 2027-01-02

Drift across the tree.

### Added

- **`drift` on a package**: the same name at more than one version in one tree, with the version,
  file and line that asked for each. Two versions of one package in one tree is the most common
  cause of a bug that only happens in one directory, and until now the second version was thrown
  away by the dedupe before the check ever saw it.
- Each occurrence in the document now carries the `version` that file asked for, which is what
  makes the drift visible at all: the merged record still takes the first pin, as before.
- The text report prints a `drift:` block naming every version and its file.
- `test/drift.js`: a monorepo with three versions of one name in three packages, the same name
  twice at the same version (no drift), and a range-only record (no drift).

### Changed

- Schema 30 for `drift` and the occurrence `version`.
- Drift is a fact, not a verdict: no rule id and no exit-code change. Block 13 puts rule ids on
  the hazards at 23.0.0, and drift is one of them.

## 22.7.0 - 2027-01-02

Prereleases.

### Added

- **`prerelease-only`**: a range that nothing stable satisfies but a prerelease would now says
  so, instead of reading as a bare "no published version satisfies this". The finding names the
  prerelease and warns: the install cannot succeed as written, and the version that would satisfy
  it is one nobody chose on purpose.
- The rule is new (`prerelease-only`, warn by default), so it can be raised to a block with
  `rules: { "prerelease-only": "block" }` like any other.
- `test/prerelease.js`: a range only a beta satisfies, a prerelease of the exact version asked for
  (still unsatisfied - npm's rule, and the reason a beta cannot sneak in), a range that names the
  prerelease, a stable hit winning over a prerelease, and a blocked name keeping the bigger
  finding.

### Changed

- Schema 29 for the `prerelease-only` status.
- `semver.satisfiesPrerelease` asks the comparators without npm's anchoring rule, which is how the
  tool can say "a prerelease would satisfy this" without ever resolving to one.

## 22.6.0 - 2027-01-02

Downgrades.

### Added

- **`direction` and `downgrade` on a changed package in `diff-lock`**, and a `downgrades` count
  in its summary. `worthALook` only noticed a drop across a major version; a lock bump that goes
  from 1.9.0 to 1.8.0 is the same act as one that goes from 2.1.0 to 1.9.0, and both are now
  named. A version that does not parse - a git ref, a tag - has no direction and no claim is made
  about it.
- The text report marks a move down `DOWN` and says once below the list: "a rollback and a
  mistake look the same from here, so this names neither". The block's own words, and the reason
  the sentence does not judge.
- `test/diff-lock.js`: a fixture pair in each direction, plus an unparseable version that gets no
  direction.

### Changed

- Schema 28 for `direction`, `downgrade` and `downgrades`.
- `diff-lock` still exits 0 on a downgrade: it is a review tool, and this version adds a fact and
  a sentence, not a gate. A gate over a lock bump is a different decision and is not taken here.

## 22.5.0 - 2027-01-02

The nearest usable version.

### Added

- **A suggestion for a pin that is too new.** When the minimum age policy warns or blocks a
  dependency, the version the range should have asked for is named: the newest version that both
  falls in the range and has been out long enough to have been read. It is printed and never
  written - a version suggestion is not a fix, and the range is the project's decision.
- **`versionTimes`** in the registry answers: the publish date of each of the newest 40 versions,
  read from the same response the tool already fetches, so it costs no extra request. npm reads
  `time`, PyPI the first upload of each release, crates.io `created_at`. The cap is 40 because
  the answer is cached and an old package can carry a thousand versions.
- `suggestion` on a package in the check document: `{ version, age }`, or `{ why }` when there is
  nothing to name - no range, no per-version dates, or every version in the range is too new.
- `test/nearest-usable.js`: three versions satisfy the range and only one is old enough, the
  pinned version is never suggested back, an out-of-range old version is ignored, the three
  sentences for no suggestion, and an end-to-end run that names 1.2.0 and leaves the manifest
  byte-identical.

### Changed

- Schema 27 for `suggestion`.
- The `too-new` reason carries the suggestion in the same sentence: "the latest version was
  published 2 day(s) ago, under the 7-day minimum, and 1.2.0 satisfies ^1.0.0 and is 40 days old".

## 22.4.0 - 2027-01-02

A minimum age per kind and per scope.

### Added

- **`minAgeDays` as a table.** A number still sets one window for the whole tree; an object sets
  them per dependency kind and per scope:
  `{ "default": 7, "prod": 14, "dev": 0, "scopes": { "@my-org": 0 } }`. A package takes the first
  that applies - its scope, then its kind, then the default - so a shipped dependency can wait two
  weeks while a dev tool waits none, and one number no longer forces the strictest window on
  everything in the tree.
- The `too-new` reason names the window that applied when the policy is a table: "under the 7-day
  minimum for shipped dependencies".
- `test/age-policy.js`: the same release date judged as too new for a shipped dependency and fine
  as a dev tool, a config table applied end to end, and a scope window winning over the kind
  window.

### Changed

- `policy lint` and the policy sentence write the table out (`default 7, shipped 14, dev 0,
  @my-org 0`) rather than printing a number that is not the whole policy.
- The summary line says "judged against the minimum age its policy sets" when there is more than
  one window to name.
- `schema/policy.schema.json` accepts both shapes; the check document is unchanged, so the schema
  version does not move.

## 22.3.0 - 2027-01-02

A runtime past its date, said with its source.

### Added

- **`data/runtimes.json`**: a shipped, dated table of runtime end-of-life dates for Node.js,
  Python, PHP, Ruby and Go. Every date carries the page it came from and the day that page was
  read; a branch whose maintainers have published no date carries null rather than a guess, and
  a Go date is derived from the release policy the page states rather than invented.
- **`runtimes`** in the check document: every runtime floor the tree declares, with the file and
  line that declared it, the branch it belongs to, the date that branch went out of support, the
  source of that date, and a sentence saying it. A floor past its date is `end-of-life`, one
  still inside its window is `supported`, and one the table has no date for is `unknown` - said
  out loud, because a question that was asked and could not be answered is worth a line.
- Floors are read from `engines.node`, `requires-python`, `python_requires`, `require.php`,
  `ruby` in the Gemfile, and the `go` directive. Only the floor is read, never a range: the
  question is the oldest runtime the tree says it will run on.
- `test/end-of-life.js`: the table's own integrity (every date has a source), one past and one
  current fixture per runtime, the branch shapes, month-only dates read as the end of the month,
  every manifest shape giving up its floor, and a manifest that names no runtime claiming
  nothing.

### Changed

- Schema 26 for `runtimes`.
- The text report prints a `runtime end of life:` block when a floor is past its date.

## 22.2.0 - 2027-01-02

A withdrawn release names the version to use instead.

### Changed

- **`yanked-release` and `deprecated-version` now name the nearest version that is still
  installable.** The warning used to say only that the pin could not be installed; it now
  says which version to pin instead, taken from the list the registry publishes, never from
  the withdrawn release itself and never from a version that does not exist. Where the
  registry answer carries no version list - a name answered from the shipped popular list -
  the warning says that instead of guessing, which is the honest reading of what it knows.
- The ecosystem travels with the call, so the suggestion is compared in that ecosystem's own
  ordering: a PyPI suggestion is ranked as PEP 440, a crates.io one as semver.

### Added

- `test/yanked.js`: a deprecated npm pin, a yanked PyPI release and a yanked crates.io
  release, each checked for the version it names instead, plus the suggestion rule itself
  (never the withdrawn version, nothing when there is nothing else, nothing from a list that
  does not exist).

## 22.1.0 - 2027-01-02

Total range parsing.

### Added

- **`unparsed-range`**: a range this reader cannot parse is reported as its own rule instead
  of leaving the name's verdict alone. Silence used to read as clean, and a clean verdict
  over a range nobody read is the kind of clean that breaks a build a month later.
- **`skippedPackages`** in the check document: the specs a run did not read and why - a
  tarball, a folder, a git ref, a workspace link. They were counted before and never named.
- `test/range-parsing.js`: one fixture per syntax family on both sides (npm caret, tilde,
  comparator pairs, x-ranges, stars, tags, unions, unions with a prerelease, bare majors,
  hyphen ranges, aliases, tarballs, folders, workspace links; PyPI pins, wildcard pins,
  compatible releases, ranges, exclusions, arbitrary equality, direct references) and the
  invariant the version is for: every one of them parses, or reports the rule, or says why
  it is not a registry range at all.

### Changed

- Schema 25 for `skippedPackages`.
- A range nobody can read now warns rather than passing quietly. A project that would rather
  fail on it can raise the rule with `rules: { "unparsed-range": "block" }`.

## 22.0.0 - 2027-01-01

The gate, as one entry point. Block 12 complete.

### Added

- **`slopwright gate [path]`**: a tree path in, a verdict document out, three exit codes -
  0 pass, 1 refuse, 2 cannot check. Everything the block built is behind it: the names the
  tree declares, the pins its lock records, the acceptances in `.slopwright/allow`, and the
  fix for every refusal in the shape an agent can act on.
- `schema/gate.schema.json` and `docs/GATE.md`: the protocol as a document and as prose, so
  a package manager, an editor or an agent can call it without knowing how it is made.
- `test/gate.js` proves the block the two ways it asked for: three real package managers
  wrapped (npm, pip and cargo each refuse a typo and never reach the package manager), and
  an agent-shaped consumer that reads the refusal document, applies the edit it names with
  no person in the loop, and re-runs to a pass.

### Notes

- 2 is never clean and never broken: it means nobody could answer, and a gate that cannot
  answer does not let an install through.
- No daemon, no proxy, no interception of an install the gate did not start. It runs when
  something calls it, and says so when it did not run.

## 21.9.0 - 2027-01-01

The gate's own log.

### Added

- **`.slopwright/gate.log`**: every gate decision, one line each, with what decided it - the
  verdict, the rule, the reason, the evidence, which fallback answered and how long it took,
  and whether an acceptance let it through. A week later the question is "why was this
  allowed in", and the answer is on disk rather than in somebody's memory of the run.
- **`slopwright gate-log [--limit n]`**: the decisions read back, newest last, with their
  evidence under them. A line the reader cannot parse is named rather than skipped, and a
  tree where the gate has not run says so instead of printing an empty list.
- `--no-gate-log` for a run that must leave no trace of itself.
- `test/gate-log.js`: refuse one name, allow another, read both back with their evidence.

### Notes

- A log that cannot be written is a warning, not a failed gate: the verdict is the job, and
  the warning says the record is missing rather than letting the next person believe the
  decision was never made.

## 21.8.0 - 2027-01-01

The gate in a warm session.

### Added

- **`slopwright add --watch-gate`**: one process that reads names from stdin, one per line
  (`name`, or `ecosystem name`), and answers each with the same document `--json` prints,
  one per line. The point is what it does not pay for again: the data files are loaded once
  and the cache is warm after the first answer, so an editor can ask on every save without
  a cold start per keystroke.
- `test/watch-gate.js`: ten edits through one session, each answered inside the budget, with
  every answer coming from the warm cache rather than a registry.

### Notes

- The diagnostic shape an editor reads is already the one `--format vscode` and
  `--format lsp` write; the warm session adds the same state without the printed report, so
  the check can happen before the file is saved instead of after the build.

## 21.7.0 - 2027-01-01

The lock gate.

### Added

- **`slopwright lock-gate [path]`**: the lock as an install sees it. Every entry has to
  resolve to a name that exists and carry the integrity the lock records, or it is refused
  by name, with the file and the reason. Exit 0 pass, 1 refuse, 2 cannot check.
- The lock's own pins are checked, not only the manifest's: a lock entry whose version was
  edited to one that was never published refuses, which is the case a scan cannot see -
  a scan reads a lock as names, and an install follows its pins.
- An entry that kept its `resolved` and lost its `integrity` refuses as a hand edit: npm
  writes the two together, so one without the other was not written by npm.
- A tree with no lock is a cannot-gate (exit 2), not a pass: a lock gate that passes on
  nothing is a gate that never runs.
- `schema/lock-gate.schema.json` for the document, and `test/lock-gate.js` for the two
  cases the plan asks for - an untouched lock that passes and a hand-edited one that
  refuses - plus a never-published version, a missing name and a tree with no lock.

## 21.6.0 - 2027-01-01

A time budget for a gate.

### Added

- **`--budget <seconds>`** on the gate, five by default, with a fixed order of fallbacks:
  the cache, then the snapshot, then the registry while there is budget left, then a
  refusal that says which of them it used. A gate that takes forty seconds is a gate people
  alias around, so the first stage asks only what is already in hand and cannot hang on a
  registry at all.
- The verdict document carries `budget`: the cap, which fallback answered, how long it
  took, and whether the cap was reached before anything answered. A fallback that ran and
  found nothing is not a fallback that succeeded, so `used` is `none` then, not `cache`.
- `test/budget.js`: the three cases the plan asks for - a tree whose answers are all cached,
  a name only the snapshot carries, and a name nobody can check - plus one that a budget too
  small to reach the registry ends in a refusal rather than a wait.

### Changed

- Schema 24 for the `budget` field.

## 21.5.0 - 2027-01-01

Fail closed.

### Added

- **`--require-verified`** on the gate: a name nobody could check is a refusal, whether the
  run was offline or the registry was not answering. Without it an unverified name is a
  cannot-check (exit 2); with it the gate refuses (exit 1) and writes the refusal document,
  with no rename to make and the reason said, so a consumer that only understands a pass
  and a refusal blocks instead of proceeding. The verdict stays `unknown`, because that is
  what it is: the flag changes what the gate does about it, not what the tool knows.

### Verified

- An offline run that blocks and a run with the answer behind it that passes.

## 21.4.0 - 2027-01-01

The refusal document.

### Added

- **`refusal` in the gate's document**: when the gate refuses a name, the verdict carries
  a document with the exact fix - the kind of fix, the name it should have been, the
  command that writes it, and the lines in the manifests at the root that name the wrong
  one. An agent handed only an exit code guesses and retries; an agent handed this fixes
  the tree on the first try.
- `schema/refusal.schema.json`: the refusal as a schema, and the verdict document's own
  schema now describes the field.
- `test/refusal.js` is the consumer: it reads the document, applies the edit it names
  without a person in the loop, re-runs the gate and the scan, and gets a pass.

### Changed

- Schema 23 for the new field.

### Notes

- A name with no neighbour one keystroke away gets `fix.kind: "none"` and the reason,
  rather than a guess: a suggestion further away than a keystroke is not a fix.
- A name the repository accepted carries no refusal: the gate passed, and there is nothing
  to fix.

## 21.3.0 - 2027-01-01

The allow file.

### Added

- **`.slopwright/allow`**: what a repository has decided to accept, one line each -
  `ecosystem:name <expiry|never> <reason>` - with `#` comments. The gate reads it; the
  scan does not. That is the point: a reviewer still sees every accepted name in the
  report, and an install proceeds past the ones already decided instead of being refused
  for a decision somebody already made.
- **`slopwright allow`**: the reviewer's view of the same file, with each entry's reason,
  its expiry and whether the decision still stands.
- An acceptance carries a reason or it is not a decision: a line with no reason, an expiry
  that is not a date or `never`, a name with no ecosystem, or an ecosystem this tool does
  not know is an error the gate refuses on, naming the file and the line. A gate that drops
  a line quietly is a gate nobody can reason about.
- An expired acceptance refuses the name again and says the date it lapsed. `never` does
  not expire. `--write` follows the gate, so an accepted name can be written and a refused
  one still cannot.

### Changed

- Schema 22: the `add` document carries `allow` - the acceptance that let a blocked name
  through, its file, its expiry, its reason and whether it still stands. A new field moves
  the number before a strict consumer meets it.

## 21.2.0 - 2027-01-01

The gate in front of the install.

### Added

- **PATH shims for npm, pip and cargo**: three small scripts, `bin/shims/{npm,pip,cargo}`,
  that sit on PATH ahead of the real package manager. When the command would add a name,
  the name is judged by `slopwright add` first: a refusal exits 1 and installs nothing, and
  a gate that cannot answer exits 2 rather than letting an unverified name through. A
  version is not a name (`lodash@4.17.21` is judged as `lodash`), a scoped name keeps its
  scope, `-r requirements.txt` names no package on the command line, and anything that is
  not an install goes straight through without a request.
- **`slopwright shims`**: `shims list` says what they do, `shims <name>` prints one, and
  `shims --install <dir>` writes all four files executable and prints the PATH line.
- `docs/SHIMS.md`: install, what they do, what they deliberately do not do (no daemon, no
  proxy, no interception of an install the shim did not start), and the two settings.

### Verified

- `test/shims.js` uses a stub package manager that records the call: it proves the refusal
  exits 1 with nothing installed, that a real name runs the original command line, and that
  a gate which errors or cannot check a name fails closed. The real install against a real
  registry is a separate case, and it says why it skipped when it skips.

## 21.1.1 - 2027-01-01

The fixture a clean checkout lost.

### Fixed

- `fixtures/vendored/node_modules/left-pad/package.json` was never committed: `.gitignore`
  excludes `node_modules/`, and the fixture that proves a vendored tree is read is inside
  one. The working tree was green and a clean checkout was not, which is the failure mode
  that makes a green suite worth nothing. `.gitignore` now re-includes a `node_modules`
  that sits under `fixtures/`, so no fixture of this shape can be eaten again.

### Verified

- The full suite, run from a fresh clone of the tagged tree rather than from the working
  tree that had the untracked file in it. From this version on, that is how a version is
  proved before it is tagged.

## 21.1.0 - 2027-01-01

One name, before it is added.

### Added

- **`slopwright add <ecosystem> <name>`**: the verdict for one name, printed with the
  evidence behind it, for npm, pypi and cargo. The name is judged by scanning a tree that
  holds only it, so the answer comes from the same engine, the same rules and the same
  evidence a full scan uses: a name alone gets the verdict and the rule it gets inside a
  tree, and the test asserts exactly that for a typo, a real name and a name in the wrong
  ecosystem.
- **`--write`**: the manifest entry, and only when it is asked for. The line is inserted
  into the text the file already has, so the diff is one added line and nothing else in the
  document moves. The version written is the one the registry publishes, asked for even
  when the scan did not need to ask. A blocked name is never written, and a name nobody
  could verify is never written: the write follows the verdict, it does not replace it.
- `schema/add.schema.json`: the verdict as a document, checked against real output by
  `slopwright contract`.

### Notes

- `add` writes npm, pypi and cargo manifests. For any other ecosystem it says so and names
  the command that answers the same question, rather than writing a file shape it does not
  know. A `Cargo.toml` is never invented: a manifest with no `[package]` and no `[workspace]`
  is not a crate.

## 21.0.0 - 2026-12-31

The whole-tree scan, and the end of block 11.

### Added

- **`--strict-coverage`**: exit 2 when a kind of file that holds names was there and was not
  read. A clean verdict over a tree whose README was skipped is the false comfort this flag
  exists to refuse; the message names the kinds and says what would read them.
- **`fixtures/whole-tree`**: one name in each of the eleven places a name can be asked for -
  a manifest, a requirements file, JavaScript, Python, a notebook, a Dockerfile, a workflow,
  a Makefile, a shell script, a devcontainer and a README - with every one found, each naming
  its file, and the ledger naming every kind it read.

### Verified

- The corpus stays clean with every reader switched on: reading more of the tree adds no
  false findings.

This closes block 11, where the names actually are: undeclared imports, the Python
distribution map, notebooks, container files, CI workflows, shell and make, docs behind a
flag, vendored trees, the coverage ledger, and this proof of the whole.

## 20.9.0 - 2026-12-31

The coverage ledger.

### Added

- **Every run prints what it read and what it did not**: a count per file kind, and a
  separate line for a kind that exists in the tree and was skipped. A clean scan over a tree
  whose notebook was skipped is a false comfort, and the ledger is the sentence that says so.
- The kinds are a table the readers register in, so a file kind the tool knows and did not
  read cannot be counted as covered. A file kind nobody reads is not in the ledger at all,
  rather than appearing as a clean row.

## 20.8.0 - 2026-12-31

Vendored trees.

### Added

- **`vendored-package`**, a new rule: a package sitting in `node_modules`, `vendor`,
  `third_party`, `bower_components` or `jspm_packages` that the lock does not mention. It
  installs anyway and every check this tool makes is blind to it, which is what a
  hand-copied package looks like.
- Scoped packages are read under their scope, and a package the lock does mention is not
  reported: the lock is what makes a name explainable.
- The vendored directories stay skipped by the walk - reading every file in node_modules is
  a different program - but the names inside them are named.

## 20.7.0 - 2026-12-31

Docs and snippets, opt-in.

### Added

- **Markdown is no longer read by default.** A fenced code block in a README is an example,
  and an example is written before the code exists - a good early signal and a bad gate.
- **`--include-docs`** reads fenced snippets and inline code spans as commands, with the
  README and the line each name is on.
- Shell scripts, Makefiles, Dockerfiles and devcontainers are still read without a flag:
  they are commands people run, not examples people read.

## 20.6.0 - 2026-12-31

Shell, make and devcontainers.

### Added

- **Install lines in a Makefile recipe, a shell script and a devcontainer command** are read
  as locations for the same names the rest of the scan judges, each with its own file and
  line. These are the places a build installs something no manifest declares.
- **A commented-out install is not read**, in a Makefile or a shell script: the comment is
  removed before anything is matched, so a line somebody turned off stays off.
- A Makefile variable assignment is not a command, and a devcontainer's `image` is not
  either: only the command fields are read, at the line the string is written on.
- `.devcontainer` is walked the way `.github` is, because it holds commands a codespace runs
  before anybody types anything.

## 20.5.0 - 2026-12-31

CI workflows: the action a build trusts.

### Added

- **`uses: owner/repo@ref` is checked against GitHub's own API.** A made-up action fails the
  build at its first step, which is the same mistake as a made-up package in a place nobody
  scans; it now blocks with the workflow file and line. A local action and a `docker://`
  reference are not repositories and are skipped.
- **`missing-action`** (block) and **`action-unchecked`** (unknown). A rate limit, a failed
  request or an offline run with no recorded answer is unknown, never clean, and the reason
  says which it was.
- Answers are cached with the other registry answers, so a workflow checked once is not
  asked about again on every run.
- Install lines inside a `run:` step are read as the ecosystem the command names.

## 20.4.0 - 2026-12-31

Container files.

### Added

- **Install lines in a Dockerfile `RUN`** are read as locations for the same names the rest
  of the scan judges: `pip install`, `npm install` and the other managers, with the line the
  command starts on - a line continued with a backslash is one command.
- **A `FROM` image reference is its own kind.** It is named in the run's output and never
  looked up as a package: an image is not an npm name and calling it one would be checking
  the wrong registry. Image references are read on every run, not through the manifest
  cache, because a Dockerfile skipped as unchanged still pins what it pins.
- **apt, apk and yum names are left alone.** They belong to a namespace this tool does not
  check.

## 20.3.0 - 2026-12-31

Notebooks: Python that arrives in a .ipynb.

### Added

- **Code cells in `.ipynb` files are read as Python.** A large share of AI-written Python
  arrives in a notebook, where no manifest will ever mention the name.
- A finding carries the **cell** as well as the line, and reads `file:cell:line`, because a
  line number alone points at nothing a person can find in a notebook.
- Outputs and markdown cells are not read: a word printed by an earlier run is not a
  dependency of this one, and prose that mentions a name is not an import.
- A notebook that is not JSON is skipped rather than stopping the scan.

### Changed

- **Document schema 21.** A finding carries `cell`, and the contract's own rule is that a
  new field means a new schema number before a strict consumer meets it. Schema 10 through
  21 are still one shape apart from that field; the frozen claim of 20.0.0 was about the
  fields it had, and this is the first one to move it.

## 20.2.0 - 2026-12-31

Python imports and the distribution map.

### Added

- **`data/py-distributions.json`**: a shipped map from top-level import name to the
  distribution that ships it, with its source and date. `yaml` is PyYAML, `bs4` is
  beautifulsoup4, `PIL` is Pillow, and 83 more.
- A Python import is judged as its distribution, and the finding says which import it came
  from: "well known package (imported as bs4)". Checking the import string as a package was
  checking the wrong name.
- **`unknown-mapping`**, a new rule: an import the map does not hold is reported as unknown
  rather than judged as a package, because guessing which distribution it means is exactly
  how a correct import gets called a typo.

## 20.1.0 - 2026-12-31

Undeclared imports: the name the manifest never got.

### Added

- **`undeclared-import`**, a new rule: a package specifier in a `require`, an `import`, an
  `export ... from` or a dynamic `import()` that no manifest declares. It warns rather than
  blocks - the build fails later, on a name that was never installed - and it says which
  file and line the import is on.
- A tolerant lexer over JS, TS and JSX: comments are removed with strings respected, and
  each specifier is classified as relative, builtin, alias or package. Only a package can be
  undeclared, and a tsconfig `paths` alias is not a package.
- **`--no-imports`** turns the rule off for a tree whose imports are not the question.
- One name is one row: when the registry already judged the name, the row it produced is the
  row, and the undeclared import is added to its reason rather than given a second line.

### Verified

- A fixture with a plain `require`, a JSX import, a dynamic `import()`, a builtin, a
  relative path and a tsconfig alias: exactly the three undeclared packages are reported.

## 20.0.0 - 2026-12-31

Schema 20, and the frozen specification.

### Changed

- **Document schema 20.** Schema 10 through 20 are one shape: the number moved to mark that
  the documents are not going to change again, not because the fields did. A document in
  that window reads as it is and says which number it came in as.
- `check --json`'s `sbom` is gone, as 19.3.0 said it would be: the run manifest records every
  file a run wrote with its hash, which is what the field was trying to say.
- The compatibility matrix covers 3 through 20, generated from the fixtures and the reader,
  and says plainly which versions have a real document behind them and which are the
  declared window.

### Verified

- The conformance suite is green against this implementation and red against a deliberately
  broken one, and the compatibility matrix is generated and compared in the suite.

## 19.9.0 - 2026-12-31

The limits page: what this tool does not check, from the code itself.

### Added

- **`docs/LIMITS.md`**, generated by `scripts/limits.js` from `LIMIT:` annotations in the
  source: no external timestamping authority, a local signature proves the file did not
  change but not who was at the keyboard, install scripts are reported not analysed, the
  conformance cases cover the contract and not the wording, and a lock file's text is not
  an install.
- **`slopwright limits`** prints the same page, and `--json` gives the list as data. A
  promise on a plan page is a promise nobody can grep; this one the tool can say out loud.
- The suite fails when an annotation is missing from the page, and when the page is stale.

## 19.8.0 - 2026-12-31

The migration guide, generated from structured changelog entries.

### Added

- **`data/changelog.json`**, generated by `scripts/changelog-data.js` from CHANGELOG.md: every
  release with its date, its major and its sections as written. The prose changelog stays the
  page people read; this is the structure a guide can be built from.
- **`docs/MIGRATION.md`**, generated by `scripts/migration-guide.js`: a section per major with
  the releases inside it, the behaviour changes oldest first, and pointers to conformance and
  the compatibility matrix.
- A wrapped bullet is kept whole. A guide that stops mid-sentence is a guide nobody can act
  on, and the suite fails on an entry that ends on a comma or a joining word.

## 19.7.0 - 2026-12-31

The compatibility matrix, generated rather than remembered.

### Added

- **`docs/COMPATIBILITY.md`**, generated by `scripts/compatibility.js` from the schemas, the
  reader's own range and the contract fixtures: what this release writes, what it reads, and
  a row per document version with whether it is upgraded on read.
- The page states plainly what it is not: a history of which release wrote which schema.
  That lives in the tags, where it cannot drift.
- The suite holds the page, the reader and the tool to each other, so a range that changes
  in one place and not the others fails.

## 19.6.0 - 2026-12-31

Golden documents: one checked-in document per command, compared in the suite.

### Added

- **`fixtures/golden/`**: a real document from `check` (blocked and clean), `explain`,
  `audit` and `history`, generated by `scripts/golden-documents.js` and compared in the
  suite. A schema that is validated but never read against a real document drifts in the
  fields nobody asserts.
- Times and paths are normalised to markers before a document is written, so it does not
  fail because of the clock or the directory; each run gets its own copy of the shipped
  cache, so a cache that says "unchanged" on the second run cannot change the document.
- A change to one field fails the comparison, which is what the checked-in document is for.

## 19.5.0 - 2026-12-31

The rule id registry: an id is permanent.

### Added

- **`data/rule-registry.json`**, generated by `scripts/rule-registry.js`: every rule id this
  tool has ever reported, with the version it first appeared in and whether it is retired.
  A rule that stops existing stays in the registry marked retired, so its id is never free
  for a different rule to take - an id is what a policy, a baseline and a waiver all refer
  to, and reusing one would silently rewrite somebody's history.
- Ids that predate the registry say `pre-registry` rather than a version guessed after the
  fact.
- The suite holds the registry and the catalogue to each other, and fails when the file on
  disk is not what the script writes.

## 19.4.0 - 2026-12-31

Version negotiation: the reader says what it read, and refuses what it cannot.

### Added

- The contract reports the range this reader accepts (schema 3 to the one it writes) and,
  per document, the version it read and whether it was upgraded.
- **`--require-schema <n>`** sets a floor: a document older than it is refused with both
  versions named, on one document (`--doc`) or across the whole contract.
- A document older than the reader accepts is not upgraded by guess: it is refused.

## 19.3.0 - 2026-12-31

Deprecation: a field can leave without the exit being a surprise.

### Added

- A schema field may be marked **deprecated** with what replaces it and the schema version
  that will not carry it. A document using it still reads; the reader says which field and
  what to use instead. A deprecation that breaks a caller is a removal with extra steps.
- **`slopwright contract --doc <file> --schema <file>`** reads one document against one
  schema and reports what is deprecated in it, with `--json` for the same answer as data.
- The suite checks the annotations themselves: a deprecated field with no replacement or no
  removal version fails, so a field cannot be half-retired.
- `check --json`'s `sbom` is the first field to be marked: the run manifest records every
  file a run wrote with its hash, which is what that field was trying to say. It is removed
  in schema 20.
- A field present as null is not treated as a use of it.

## 19.2.0 - 2026-12-31

Conformance: the specification, as cases any implementation can be held to.

### Added

- **`slopwright conformance --binary <path>`** runs the specification's cases against a
  binary and prints a verdict per case: an exit code, a field in the JSON, or a field that
  must be present. `--cases <file>` runs a different set; the shipped set is
  `data/conformance.json`.
- Every case says why it exists, so a reader can tell a contract from a habit of this
  implementation.
- The suite is proved against a deliberately broken binary: one that answers success to
  everything fails the cases, and the failure names the case and what was wrong.

## 19.1.0 - 2026-12-31

A written specification, generated from what it describes.

### Added

- **`docs/SPEC.md`**: every document this tool writes with its fields, every exit code and
  every rule id, written so another implementation could be built from it. It is generated
  by `scripts/spec.js` from the schemas, the help text and the rule catalogue, so the
  versions it states are the versions the tool has.
- The specification names no source file: a specification that points at an implementation
  is a description of that implementation, and the suite refuses one.
- `docs/CONTRACT.md` said schema 6 while the tool wrote 10. It now states the current
  number, and the suite fails when the page and the code disagree.

## 19.0.0 - 2026-12-31

The audit trail: what was known on a date, and from which file.

### Added

- **`slopwright audit-trail <dir> --on <date>`** reads a directory of scans, histories and
  policies, and reconstructs what was in force on that date: the newest scan recorded by
  then with its findings, the policy in force with the waivers that applied, and how many
  runs the history holds. Every part of the answer names the file it came from.
- A file with no date of its own is dated by its modification time and the answer says so,
  because a file time is a fact about this filesystem, not about when a decision was taken.
- A date before anything was recorded is refused with a reason rather than answered with an
  empty page.

This closes block 9, the record: compaction, signatures, manifests, decisions, attestation,
timestamp origins, retention, many roots, the audit export, and this.

## 18.9.0 - 2026-12-31

An audit export: what was known, and what was accepted.

### Added

- **`slopwright audit-export [path] --out <file>`** writes one file for an auditor: every
  finding with the evidence behind it, the decision that applied to it (waiver, baseline or
  an explicit none) with the file, line, reason, expiry, owner and ticket, the rules in
  force with their severities, the tool version and the counts.
- A name a decision silences is exported too, marked accepted, so the file answers "what
  was accepted" and not only "what was still broken".
- The export checks itself before it is written: a finding in the report that the file does
  not carry is a failure, not a shorter file.

## 18.8.0 - 2026-12-31

One history, many roots.

### Added

- **`history --root <path>`** narrows a history file to the runs recorded for one root, so
  a monorepo and a single repository can share one record without their runs answering for
  each other. The answer says which root it was narrowed to and how many roots it covers.
- A root with no runs is refused by name rather than answered with an empty table.

## 18.7.0 - 2026-12-31

Retention: old runs can go, the run a decision rests on cannot.

### Added

- **`history --keep <days>`** drops entries older than the cutoff, keeps the rest in the
  order the runs happened, and names what it kept and why.
- A waiver may carry **`run`**, the run it was taken against. An entry that a live waiver
  cites is never deleted: it is the evidence the decision was taken against, and deleting
  it would leave the waiver referring to nothing. The command prints that entry with the
  waiver's name. An expired waiver holds nothing back, because it no longer silences
  anything.
- **`--dry-run`** says what would happen and writes nothing.

## 18.6.0 - 2026-12-31

Timestamps that say whose clock they came from.

### Added

- **`timeOrigins` in the check report**, on stdout and in the `--json-file` report: every
  time field the report carries, with the origin it came from - registry, scan, flag, policy,
  file or record - and one sentence saying what it means. A published date is the registry's
  claim; a fetch time is this machine's; the two are never presented as the same fact.
- A declaration for each time field in one place, and a suite check that walks every schema
  and fails on a time field with no declared origin, and on a declared origin nothing uses.
  A count called `sinceSkipped` is a number and is not treated as a time.

## 18.5.0 - 2026-12-31

An attestation statement, in the shape a supply-chain review already reads.

### Added

- **`slopwright attest <manifest>`** writes an in-toto Statement v1 about the run: the
  manifest's artifacts as subjects, each with its sha256, and the predicate holding the
  tool, the run id, the rules, the counts and the findings with their rules and reasons.
  The statement is built from the manifest, never from a second reading of the scan, so the
  subjects and the record they speak for cannot drift apart.
- **`slopwright attest --verify <statement>`** is the shipped check: it finds the manifest
  the statement names, and reports as attested, statement edited, file changed, file
  missing, not in manifest, or manifest changed. Each is a different failure and the report
  says which one happened.
- A statement edited after it was written is caught against the manifest; a report edited
  after the run is caught against the file; a manifest edited after the statement is caught
  against its own hash.

## 18.4.0 - 2026-12-31

The decision log: what the run was allowed to accept, and where it says so.

### Added

- **review prints a decisions section**: every waiver, baseline entry, downgrade and
  off-switch the run stood on, each with the file and line it is written on, and its reason,
  expiry, owner and ticket. A flag shows as "the command line".
- The same list in `review --json` as `decisions`, so a tool can read what was accepted
  without parsing prose.
- An expired waiver is reported as an expired waiver, not as a live decision.
- A decision does not change the verdict: it explains the number a reviewer is reading.

## 18.3.0 - 2026-12-31

Run manifests: what a run was made from, and what it wrote.

### Added

- **`--manifest <file>`** records every file the run wrote - JSON, SARIF, JUnit, HTML, SBOM,
  the Azure and GitHub summaries - with its size and sha256, next to the inputs the run had:
  the root, the tool version, the run id, the rules in force, the snapshot that answered and
  the counts. A file the run asked for and did not write is recorded as not written, not
  left out.
- **`slopwright manifest <file>`** re-hashes each recorded file and reports three answers
  separately: as recorded, changed, missing. A changed or missing file exits 1 and names the
  file; `--json` gives the whole check as a document.
- Paths inside the manifest's own directory are recorded relative to it, so a directory of
  reports can be copied or unzipped elsewhere and still check; a report outside it keeps its
  absolute path.

## 18.2.0 - 2026-12-31

Signed history entries.

### Added

- **`history --sign <key>`** signs every unsigned entry over its canonical JSON with a
  local ed25519 key, and **`history --verify-signatures <pubkey>`** reports three answers
  separately: valid, invalid, and unsigned.
- **An unsigned entry is not evidence of a problem.** It is evidence of nothing, and the
  report says so in those words rather than folding it in with the invalid ones.
- An entry edited after it was signed verifies as **invalid**, not as unsigned, and the
  command exits 1 for it; a signature checked against a different key is invalid too.

## 18.1.0 - 2026-12-31

History that stays readable.

### Added

- **`history --compact`** folds runs that record exactly the same thing into one entry:
  the first time, the last time, and how many it was. Ninety quiet nights become three
  lines, and every change stays - the command compares the change list before and after
  and refuses to write if compaction would lose one.
- `--dry-run` reports what it would fold and writes nothing; `--json` carries the counts;
  the file is replaced through a temporary file and a rename, so a reader never sees half
  a history.

## 18.0.0 - 2026-12-31

The fix plan that travels. Block 8 is done.

### Added

- **The plan document carries what makes it applicable elsewhere**: a `planVersion`, a
  checksum over the plan and the tree it was built from, and the `sha256` of every file it
  read. `--fix --json` writes it, unchanged in shape apart from those fields.
- **`slopwright fix --apply-plan <file>`** applies it: the checksum is verified, every file
  is compared with the state the plan recorded, and the change is replayed - the plan
  carries the name, the ecosystem and the line, so nothing is judged a second time.
- A tree that has moved is refused by name (`the tree has moved since the plan was made:
  package.json`), a plan changed after it was made is refused by its checksum, and a
  `planVersion` this build does not read is refused as itself. Nothing is written in any
  of those cases.

### The block

Block 8, "the developer's minute", is complete: why in one screen (17.1.0), more fixable
rules (17.2.0), the manifest and the lock together (17.3.0), a patch before a write
(17.4.0), editor detail (17.5.0), completions that cannot drift (17.6.0), the hook's fast
path (17.7.0), `doctor --fix` (17.8.0), `--explain-exit` (17.9.0), and this plan as its
proof.

## 17.9.0 - 2026-12-31

Why the run ended with the code it did.

### Added

- **`--explain-exit`** prints, after whatever the command printed, the code the run ended
  with and the reason for it, in the words the tool used at the time: a refusal names
  itself, a run that could not check a name says how many, and a run that ended on a
  verdict says no refusal caused it rather than inventing one.
- **Every path that ends a run with 2 records a reason.** The ninety-odd refusals in the
  source go through one `fail()` that writes the message and records it, the summary-level
  exits record the count they came from, and a test walks the source and fails on any
  `return 2` that records nothing. A new refusal cannot be added without a reason.

## 17.8.0 - 2026-12-31

`doctor --fix`.

### Added

- **Three repairs, and only three.** `doctor --fix` rewrites a cache that cannot be read
  as an empty one and says how much unreadable data it dropped; rebuilds the snapshot from
  that cache when the cache holds answers; and removes a config key this build does not
  read, leaving the rest of the file - comments, order, the keys that are read - as it was.
- **Everything else is refused with the reason.** A config that does not parse is left
  exactly as it was rather than rewritten, a snapshot with no warm cache is refused with
  `slopwright update-db` named, and a repair that would not make the file load puts the
  original text back. A repair nobody can explain is a second bug.
## 17.7.1 - 2026-12-31

`--format lsp` owns stdout, so CI is green again.

### Fixed

- **Under GitHub Actions, `--format lsp` printed its annotations onto stdout**, so the
  report carried a JSON document followed by `::error file=...` lines and any client
  parsing it failed. The machine-format list that keeps stdout clean had `vscode`,
  `gitlab`, `azure` and `bitbucket` in it and was missing `lsp`, which 17.5.0 added. It is
  the same defect 16.0.1 fixed for `--json` and `--json-stream`: a machine format owns
  stdout, and an annotation goes to stderr where a person still sees it.
- The suite now runs that case with `GITHUB_ACTIONS=true`, so the environment CI uses is
  the environment the test uses. It passed locally and failed only on the runner, which is
  the one place a format test must not be blind.

## 17.7.0 - 2026-12-31

The hook's fast path.

### Changed

- **A commit that touches only manifests is checked as those files.** The pre-commit hook
  already ran `check . --staged`; it now runs `check <the staged manifests> --ci` when the
  commit carries no source file, so the tree around the commit is never walked. A hook
  that takes four seconds is a hook people remove, and the commit already knows which
  files it changed.
- A commit that touches a source file still gets the whole staged scan, because an import
  is a name too and the fast path only knows manifests. A commit that touches neither
  exits before the tool is loaded at all.
- The manifest list the hook matches is the one the scanner reads: npm, PyPI, Cargo, Go,
  Ruby, Composer, Maven and Gradle, not the two shapes it had before.

### Measured

- Two hundred manifests, one staged: the hook reads one manifest, names the file it read,
  and finishes in about 0.1 s. The suite asserts the count of manifests read, the file
  named, that none of the other two hundred appears, and a time ceiling a person would
  accept.

## 17.6.0 - 2026-12-31

Shell completions that cannot drift.

### Added

- **`slopwright completions bash|zsh|fish`**, and the same three files checked in under
  `completions/` (`npm run completions` regenerates them). Every flag and command comes
  from the tables the parser reads, so a flag added to the parser and forgotten here fails
  the suite instead of shipping a completion that offers the wrong thing.
- The files are in the published package, and the command prints what the file holds, so a
  shell can be set up from the tool without the files being installed anywhere.

## 17.5.0 - 2026-12-31

Editor detail.

### Added

- **`--format lsp`**: the same findings as language-server diagnostics, for a thin client.
  Each entry is a `file://` URI plus a diagnostic with a range, the severity LSP defines
  (1 error, 2 warning, 3 information), the rule as `code`, a `codeDescription` link to what
  that rule means, and `data.fix` where the tool proved one. No server, no protocol
  handshake: the shapes a client already reads.
- **The vscode line carries the fix**: `path:line:col: severity: message (rule) [fix: name]`,
  because the fix is the thing a person acts on and a CI log has room for it.

### Changed

- A warning never carries a fix it did not prove: `data.fix` appears only on a block with a
  candidate, which the suite checks per severity.

## 17.4.0 - 2026-12-31

A patch before a write.

### Added

- **`--fix --dry-run --diff` prints a unified diff** of every change, writes nothing, and
  exits 1 when there is something to fix and 0 when there is not. The patch is generated
  from the same computation the write uses - `nextTextFor` is the one place a change is
  worked out - so the diff cannot describe something else than the fix.
- The suite applies the printed patch with `patch -p1 --dry-run`, which is the point of
  printing one, and checks that a clean project produces no patch and exit 0.

### Changed

- `--diff` now has two meanings and they are kept apart: on its own it still narrows the
  scan to the names a commit added, and with `--fix --dry-run` it asks for the patch. A
  ref given with `--fix` is refused with a sentence rather than guessed at.
- A path outside the working directory is named by its base in the patch header, so a
  patch made against a project elsewhere still applies with `patch -p1` from that project.

## 17.3.0 - 2026-12-31

The manifest and the lock are fixed together, or not at all.

### Added

- **`--fix` writes both.** A manifest fixed without its lock leaves the two disagreeing:
  the install resolves the old name and the tree says the new one, which is a worse state
  than the typo. A lock this tool can rewrite exactly (`package-lock.json`,
  `npm-shrinkwrap.json`) is edited as data - the dependency key and the
  `node_modules/<name>` entry - and the plan prints it as a lock row.
- **A lock a tool owns is refused by name.** `yarn.lock`, `pnpm-lock.yaml`,
  `poetry.lock`, `Pipfile.lock`, `Gemfile.lock`, `composer.lock`, `mix.lock`,
  `pubspec.lock`, `go.sum`, a Gradle lockfile and `packages.lock.json` each carry the
  generator in their own metadata, and each refusal names the tool and the command that
  regenerates it (`yarn install`, `poetry lock`, `go mod tidy`, ...). Nothing is written,
  because the manifest alone is the broken half.
- A lock the scanner did not read still counts: a manifest in a directory that holds one
  is not fixed alone either. A lock this tool cannot parse is refused with that reason
  rather than half-fixed.

## 17.2.0 - 2026-12-31

More fixable rules.

### Added

- **`scope-typo` is fixable by name.** `@tyeps/lodash` is `@types/lodash` with one
  letter in the scope, and the package inside it is real, so the fix is as mechanical as
  the name cases. The edit is shown in the plan (`@tyeps/lodash -> @types/lodash`) before
  it is written, and a dry run still writes nothing.
- **A fix never writes a name that is not on the registry.** Every candidate is checked
  against that registry's own list before anything is written, whatever produced it, and
  a candidate that cannot be confirmed is refused with that sentence rather than skipped.

### Fixed

- **A scoped name was being read as a compound.** `@tyeps/lodash` was judged as `tyeps`
  plus `lodash` and reported as a `segmented-name` with nothing to fix, because the
  segmentation split ran before the scope check. The scope is read first now, which is
  the more specific shape: one letter in the scope, a real package inside it.

## 17.1.0 - 2026-12-31

Why, in one screen.

### Added

- **`slopwright why <name>`**: the verdict, the rule and its sentence, the evidence
  behind the verdict, and the exact command that fixes it - the four things a person
  needs at the moment of the mistake, on one screen. `explain` prints everything the
  tool knows, which is right for a review and too much at a prompt.
- It is the short projection of the same document: `why` asks `explain` for the document
  and formats it, rather than building a second answer that could drift. A test runs both
  for the same names and asserts every line `why` prints comes from a field of
  `explain --json`, and that every whole number on a line is a number in it.
- `why --json` is the same projection as an object, and the exit code is the verdict's:
  1 blocked, 2 unknown, 0 otherwise. A clean name prints `fix none: nothing to fix`, and
  a name nobody could check says the fix waits for the registry instead of guessing one.

## 17.0.0 - 2026-12-31

The false-positive budget. Block 7 is done.

### Added

- **`fixtures/corpus-budget.json`**: the table every finding on a real name has to
  appear in, with a written justification - the name, the registry, the rule, and a
  sentence a reviewer can argue with. It is empty today because nothing fires, and empty
  is a measurement: the check is the same whether the table holds none or fifty.
- **`test/corpus-budget.js`** fails when a rule fires on a real name with no entry, and
  fails when an entry outlives the finding it justifies, so the table cannot become a
  list of excuses. Its teeth are tested by injecting a noisy rule and watching the
  budget refuse it until it is written down.

### The block

Block 7, "the typo model, without a model", is complete: keyboard distance (16.1.0),
token order (16.2.0), segmentation (16.3.0), the confusable table as data with its
source (16.4.0), related names as a note (16.5.0), the resolved tree as a preference
(16.6.0), the evidence in the sentence (16.7.0), the corpus as a fixture (16.8.0), rule
precision (16.9.0), and this budget as its proof. Every rule in it is explainable in one
sentence, nothing learned, nothing sent anywhere, no dependency added.

## 16.9.0 - 2026-12-31

Rule precision, in one table.

### Added

- **`corpus --precision`** prints, per rule, how many findings the shipped real projects
  produced: one line per rule the tool can report, with its count, and a total. Every
  rule reads zero today, which is the point: a rule that fires on a real name is named
  here before a user meets it. `--precision --json` carries the same numbers for a CI
  job.

### Fixed

- **The plural fold could point a typo at the shorter name.** `reqeusts` is one step
  from `requests` (a transposition) and two from `request` (a transposition and a
  dropped letter), but the fold that ignores a trailing plural made both count as one,
  and the tie-break then chose by downloads. The unfolded distance is the tie-break now,
  so the suggestion is the name the person was reaching for. On PyPI, where the demo
  lives, `reqeusts` already answered `requests`; on npm there is no `requests`, so
  `request` is still the honest suggestion there.

## 16.8.0 - 2026-12-31

The corpus names are a fixture, measured before a rule ships.

### Added

- **`fixtures/corpus-names.json`**: the 87 names the 17 real projects under
  `fixtures/corpus` carry, per project and per registry, written down as a fixture of
  their own (`npm run corpus-names` regenerates it, and the suite fails if it is stale).
- **`test/corpus-names.js`** judges every one of those names with the answer it really
  has - a real package, published years ago, 120,000 downloads a week, just above the
  line that makes an audience an audience - and fails if any rule blocks or warns. It is
  the same measurement the corpus command makes, at the rules rather than through a scan,
  so a rule change is caught in the suite before it ships.
- The measurement has teeth by construction: a deliberately noisy rule (one that fires
  on anything containing an `e`) is injected in the same test and must produce findings,
  which is what a real rule change that fires on a real name would do.

## 16.7.0 - 2026-12-31

The reason sentence carries its evidence.

### Changed

- **Every typo finding names three facts: the package it matched, the number of edits,
  and the layout those edits were measured on.** `one keystroke from chalk (90.0M
  downloads/week); 1 edit on the qwerty layout` can be checked by a reader without the
  docs; "one keystroke" alone could not. The layout named is the one the config declares,
  so a project that sets a different keyboard reads the layout it actually uses.
- Applies to `near-name`, `near-name-two-edits` and the suggestion half of
  `not-on-registry`, in npm and PyPI, and therefore to every surface that prints a
  reason: the table, `--json`, SARIF, the HTML page and `explain`.

## 16.6.0 - 2026-12-31

A hint prefers the spelling the project already uses.

### Added

- **The suggestion is read against the resolved tree.** Every name the project resolves
  is handed to the judges, and a candidate that the project already uses wins over one
  that is a keystroke closer. A project that writes `colour` throughout and types
  `colur` is pointed at `colour`, not at `color`: a suggestion that contradicts the rest
  of the project is a suggestion a person rejects.
- The preference is a preference and not a licence: it applies only to a name within
  reach of the typo, so an unrelated name in the tree is never suggested, and an empty
  tree changes nothing.

### Changed

- `nearest` takes the resolved set as an optional last argument, and the scan builds one
  set per ecosystem from the queue it is already holding, so this costs one pass over
  the names the scan had in hand and no extra request.

## 16.5.0 - 2026-12-31

A related name is a note, never a typo.

### Added

- **`related-name`**, a note-only rule. `colors` and `color`, `lodash` and `lodash-es`,
  `chalk` and `chalkjs` are the same name with a variant marker on it, and these pairs
  are the most common false positive in the tool's own corpus. The note names both
  spellings and rides beside the verdict in the text report, in `--json` as `note`, and
  in `explain`.
- The markers are `js`, `es`, `esm`, `cjs`, `mjs`, `node`, `browser`, `web`, `compat`,
  `next`, `legacy`, `lite`, `min`, `umd`, `amd`, `types`, `core` and a bare `s`.

### Changed

- **The note never changes a verdict.** A plural typosquat such as `chalks` still blocks
  as a near name with `chalk` as the suggestion, a name that is not on the registry
  still blocks, and a clean name stays clean; the note is added beside the answer, never
  instead of it.
- `related-name` cannot become a finding: it carries severity `ok`, so it never counts
  against a project in the false-positive check and a policy can still name it.
- `check --json` gains an optional `note` field per package, and the schema carries it.

## 16.4.0 - 2026-12-31

The confusable table says where it came from.

### Added

- **`data/confusables.json`**: the look-alike rule's table is data now, grouped by
  script, and every block cites the document it was read from - Unicode Technical
  Standard #39, Unicode Security Mechanisms, version 18.0.0 (revision 34), 2026-08-27,
  Table 3, read on 2026-12-31 - with a note saying which pairs the rule can act on and
  which of the standard's it cannot.
- **More scripts**: Armenian and Cherokee join Cyrillic, Greek and the Latin letters
  outside ASCII, for 88 letters across five scripts. A name spelled in any of them now
  folds to the ASCII it reads as.
- **A Cherokee capital needed its own lookup.** The skeleton lowered the letter before
  reading the table, and lowering a Cherokee capital gives a small letter the table does
  not hold, so the block was inert. The letter itself is looked up first now.

### Changed

- `test/confusables.js` audits the data rather than trusting it: every block resolves to
  a citation with a version, a URL and the dates it was read, no letter is claimed by two
  scripts, every target is one lowercase ASCII letter, every script has a name that fires
  the rule, and the forms NFKC already folds are not duplicated by hand.
- Nothing about a verdict changed: the same letters map to the same ASCII, and the
  audience line that keeps a real package safe is untouched.

## 16.3.1 - 2026-12-31

The benchmark history gate stops failing on a busy machine.

### Fixed

- **`test/benchmark-history.js` failed when the machine was busy.** It compared a
  fresh run against a baseline taken a minute earlier in the same test, so load
  between the two runs read as a regression: on this machine the second run came
  back three times slower and two cases that had not changed were counted as
  failures. That is the same mistake 16.2.2 removed from the scale guard, a gate
  that measures the machine.
- What the test asserts now is the report: `--save` writes every case with the
  time it was taken, `--compare` reads that file and passes when the numbers are
  inside the allowance, a case whose record was lowered is named as the one that
  regressed, and the other cases are printed without a failure. The other two
  cases carry headroom in the baseline, so the count is decided by the record and
  not by the runner. The numbers are still printed and still compared; the tool's
  own behaviour is unchanged.
- **`package.json` listed `test/ecosystems.js` twice**, so the suite ran it twice
  and the file count was one higher than the number of tests that exist.

## 16.3.0 - 2026-12-31

A name built out of words is not a typo of the words inside it.

### Added

- **`segmented-name`**: a name made of two popular names joined
  (`expressvalidator`, `chalkcommander`) or of one popular name with a word beside
  it (`lodashhelpers`, `chalkanimation`, `mylodash`) is reported as the words it is
  built from, not as a misspelling of the package it resembles. Nobody mistypes a
  word into another word; they compose one.
- The split is read against the popular list the scan already carries, so there is
  nothing new to download and every answer can be checked by a person against the
  same list the rest of the tool uses.

### Changed

- **A compound is never blocked as a typosquat.** Two names joined and not on the
  registry still block, because the install fails either way, but the finding now
  names the join and suggests nothing. A compound that is on the registry is a
  warn at most: it is its own package, with its own audience, and `chalkjs` is the
  case that used to block.
- **`--fix` refuses a segmented name and says why**: there is no single name it
  should have been, so the refusal is not "nothing was close enough".
- A letter typed twice is a keystroke and not a word, so `requestss` stays a typo
  of `requests`, and `lodashdebounce` stays a correction to `lodash.debounce`,
  which is the name it is written without the dot.

## 16.2.2 - 2026-12-31

The scale guard stops failing on a slow runner.

### Fixed

- **The scale proof no longer fails the build on wall-clock time.** A fixed ceiling
  measured the runner, and a ceiling derived from a calibration on a smaller tree
  did not work either: the rate is not linear, so 2,000 names at 0.17 ms each
  predicted nothing about 20,000 at 2.8 ms each. What the guard asserts is what is
  true on any machine - the memory ceiling, an exact count, every name present in
  the streamed report, and a run that completes without error - and the time is
  printed by the run and recorded in `docs/PERFORMANCE.md` for a person to judge.
- The hundred-thousand-name proof stays opt-in
  (`SLOPWRIGHT_SCALE_PROOF=full node test/scale-proof.js`), unchanged.

## 16.2.1 - 2026-12-31

The scale guard measures the product, not the runner.

### Fixed

- **`test/scale-proof.js` had a fixed wall-clock ceiling** (240 s for 100,000
  names), so a slow CI runner failed the proof with the product unchanged: on
  node 20 the same run took about 19 minutes and CI went red on every head from
  16.0.0. The ceiling is now derived from a per-name rate the guard measures on
  the same machine in the same run, three times over, with a floor so a fast
  machine cannot make it absurdly tight. A change in the shape of the work still
  moves the rate, which is what the guard is for.
- **The hundred-thousand-name proof is opt-in**, because it is the number
  `docs/PERFORMANCE.md` records and not something to run on every push:
  `SLOPWRIGHT_SCALE_PROOF=full node test/scale-proof.js`. The default run proves
  20,000 names, the same shape at a size CI can do, and still checks the memory
  ceiling, the count and the stream.

## 16.2.0 - 2026-12-31

Transposed words are their own shape, not a misspelling.

### Added

- **`token-order`**: a name whose words are a popular package's words in a
  different order is reported as its own finding, naming the package it belongs
  to, instead of landing in "two edits from" where it understated how likely the
  mistake is. `react-dom-router` against `react-router-dom` is the case: every word
  was known and the order was wrong.
- **Words are split on the ecosystem's separators**, with a camelCase hump as a
  boundary, so `react_router_dom` and `reactRouterDom` are the same three words as
  `react-router-dom`. The rule needs at least two words, a different order, and the
  same set: a missing word, an added one or a different one is not a transposition.

## 16.1.0 - 2026-12-31

Keyboard distance: a finger slipping is not a different name.

### Added

- **Layouts as data**, in `data/keyboard-layouts.json`: qwerty, qwertz, azerty and
  dvorak, each as its rows and stagger. Adjacency is derived from the rows rather
  than copied from a table, so a layout can be read and checked.
- **A weighted edit distance** in `src/distance.js`: a substitution between
  neighbouring keys costs 0.4 of an edit, a distant one a whole edit, and a
  transposition 0.6. The integer distance still decides whether a name is close
  enough to be a typo; the weighted measure decides which of two equally close
  names is suggested, so the more likely mistake comes first.
- **`keyboard` in the config**, written by `slopwright init` as `qwerty`, and
  refused if it names a layout that does not ship. The declared layout is the one
  the measure uses.

## 16.0.1 - 2026-12-31

The annotations that made every JSON report unparseable under GitHub Actions.

### Fixed

- **A machine format owns stdout.** Under GitHub Actions the tool turns `::error`
  annotations on by itself, and it was printing them to stdout even when the
  caller had asked for `--json` or `--json-stream`. A JSON report then carried
  `::error file=...` lines that are not JSON, and anything parsing it - the
  streamed-output test, a pipeline step, a person with `jq` - failed. The
  annotations now go to stderr whenever the output is a machine format, so stdout
  carries only the document that was asked for and the CI log still shows them.
- The defect was in **every version from 15.1.0**, when `--json-stream` was added
  without being added to the list of formats that own stdout. The test that would
  have caught it now runs with `GITHUB_ACTIONS=true` and asserts that every line of
  the stream parses, and that `--json` parses as one document.

## 16.0.0 - 2026-12-31

The scale proof: a hundred thousand names, inside the documented ceiling.

### Added

- **`test/scale-proof.js`**: a generated 100,000-name lockfile, scanned offline
  with the report streamed, inside the time budget and the memory budget, with
  every name accounted for. Measured at 16.0.0: 71-93 s, 270-338 bytes per name,
  0.3 MB in one window. The guard fails on the time, the memory or the count.
- **`docs/PERFORMANCE.md` records the case**, with the command to repeat it and
  the three things that make it fit: the windowed scan, the streamed report, and
  the manifest record refusing to carry a file whose extraction is over 4 MB.

### Fixed

- **A manifest whose extraction is larger than 4 MB is read again rather than
  recorded**, and the report says `read, too large to record`. Carrying a
  100,000-name lock's parse in the manifest record cost more than reading the file.
- **`--timeout` no longer refuses an offline scan.** The cold-start estimate counts
  names that need the registry, and an offline run asks for none, so it has nothing
  to run out of.

## 15.9.0 - 2026-12-31

Performance history: the numbers are written down, and a regression fails.

### Added

- **`benchmark --save [file]`** records each case's median and peak memory, with
  the version that took them and the time. The default file is
  `slopwright-benchmark.json` in the working directory.
- **`benchmark --compare [file]`** runs the benchmark, prints the table, and then
  shows each case against the baseline: the number now, the number before, and the
  change. A case that got slower by more than `--max-regression` (20% by default)
  fails the command with exit 1, naming that case; the cases that did not move are
  reported without a failure. A case the baseline never had is new, not broken.
- `--json` carries the comparison under `compared`, so a pipeline can read what
  regressed without parsing the table.

### Fixed

- A `--compare` with no baseline file exits 2 and says to run `--save` first,
  rather than comparing against nothing and calling it clean.

## 15.8.0 - 2026-12-31

A scan that cannot finish inside its budget is refused before it starts.

### Added

- **The rate a live answer takes is measured** and kept beside the cache, so the
  next run knows what this machine costs. The number is a moving average, so one
  slow registry does not become the estimate forever.
- **A tree that cannot be finished inside `--timeout` at that rate is refused**,
  with exit 2 and nothing asked: the message names how many names need the
  registry, the rate, how many requests are in flight, the estimate in seconds and
  the budget.
- A run that fits prints what it expects, so the estimate is visible before the
  answer arrives rather than only when it fails.
- With nothing measured yet, the estimate uses a documented default and says so,
  rather than presenting a guess as a measurement.

## 15.7.0 - 2026-12-31

A memory ceiling, written down and guarded.

### Added

- **A documented bytes-per-name budget** in `docs/PERFORMANCE.md`: 5,000 bytes per
  name beyond the runtime's own heap, and 1.0 MB of answers held in one window.
  Measured at 1,251-1,699 bytes per name on a 5,000-name lock, and 0.1 MB in a
  default window.
- **The scan samples its own heap** once per window and reports it when
  `SLOPWRIGHT_MEMORY_PROBE=1` is set, so the number is what the run held rather
  than what it was meant to hold. It also measures the JSON size of the answers
  in the largest window, which is the number the window exists to bound.
- `test/memory-guard.js` fails when either ceiling is crossed, and raises the
  window on purpose (`--jobs 64`, a 6,400-name window, 1.7 MB) to show the guard
  fails that run. A guard that cannot fail is a comment.

## 15.6.0 - 2026-12-31

A snapshot built from a cache, for a team that already has the answers.

### Added

- **`update-db --from-cache`** builds the offline snapshot from a warm cache
  instead of asking the registries, so a team that has scanned its estate can
  ship its own answers. `--cache` names the source, `--out` the file; the
  default is the snapshot this install carries.
- **`SLOPWRIGHT_SNAPSHOT`** points a scan at a snapshot file, and the report says
  whether the answers came from the bundled snapshot or the one supplied.
- A cache entry that is not an answer - a refusal, a timeout - is left out of the
  snapshot and counted, because a refusal is a fact about a moment, not about a
  name.

### Fixed

- `update-db --from-cache` on an empty cache, a missing cache, or a cache of
  nothing but refusals exits 2 and says which, instead of writing an empty
  snapshot that would answer every name "missing".

## 15.5.0 - 2026-12-31

A name's answers can be split across several mirrors.

### Added

- **`--registry npm=https://a/,https://b/`** takes a list. Names are sharded by a
  stable hash, so every name is answered by exactly one mirror and the same name
  picks the same mirror on every run, on every machine.
- **A mirror that stops answering loses its share.** The name that hit it is
  asked once more on the next mirror its hash points at, and the failed mirror is
  not asked again for the rest of the run.
- The report says how many mirrors are in force and how many are down, and
  `--json` carries the same numbers under `summary.mirrors` and
  `provenance.shards`.

## 15.4.0 - 2026-12-31

Request spacing that learns, per host, and says what it settled on.

### Added

- **Per-host spacing in the limiter.** A host that answers 429 has its spacing
  doubled, up to two seconds; a host that answers quickly gets it back, ten
  percent at a time, down to the base. One registry refusing no longer slows the
  registry that is answering.
- **The report prints the window each host settled on**: the host, the spacing,
  how many requests went to it and how many were refused. `--json` carries the
  same numbers under `summary.concurrency`.
- A slow answer (over 1.5 s) is counted as slow rather than treated as room to
  speed up, so a host that is merely slow does not get its spacing cut.

## 15.3.0 - 2026-12-31

A scan the budget stopped is continued, not started again.

### Added

- **`--resume`** takes the names a previous run already judged from a record
  beside the cache and asks only about the ones it never reached. A CI job that
  is always slightly too slow now finishes over two runs.
- **The record says what was asked**: the ecosystem, name, pinned version and
  spec for every judged name. A range that changed is a different question, so it
  is asked again rather than answered from a record that no longer applies.
- **A run that ends with unchecked names writes the record and says how many are
  left**; a run that judges everything deletes it, because there is nothing to
  continue. The record names the tree it belongs to, and a record from another
  tree is named on stderr and ignored.

### Fixed

- A `--resume` whose record cannot be read exits 2 rather than doing the work
  again while claiming to have continued.

## 15.2.0 - 2026-12-31

Unchanged files, by hash rather than by git.

### Added

- **A content hash per manifest**, kept in `.slopwright-manifests.json` beside the
  cache, with the packages that were extracted from the file. A file whose size
  and mtime both match the record is not opened at all; a file that was touched
  but hashes the same is read once to hash it and never parsed again. `--changed`
  needs git; this needs only the file, so it works on a shallow checkout and on a
  machine with no repository.
- **The hash is printed**, one line per manifest that contributes a name, with
  `unchanged, not read`, `same bytes, not parsed` or `changed, read again`.
  `sha256sum` gives the same value, so a skip is checkable rather than a claim.
- **The record covers the tree facts a reader depends on**: pnpm catalogs for
  `package.json`, the set of local module names for Python imports, and tsconfig
  aliases for JavaScript imports. A new `helpers.py` invalidates the Python file
  that imports it, so a recorded parse cannot outlive the tree it was read in.
- `--json` carries the same hashes under `summary.manifests`, and a narrowed scan
  (`--changed`, `--staged`) keeps the record of the files it never looked at.

### Fixed

- A manifest record that cannot be read is named on stderr and costs a full read;
  it is never treated as an empty, clean record.

## 15.1.3 - 2026-12-31

The changelog entries 15.1.1 and 15.1.2 left out.

### Fixed

- **`fixtures/policy-chain/.slopwrightrc.json` and the policy-examples cache** were
  never committed, so the suite passed in the working tree and failed from a clean
  clone at the first test that reads them. (15.1.1)
- **Four fixture index files** were never committed either: the Hackage indexes for
  `fixtures/haskell-app` and `fixtures/corpus/haskell-cli`, and the Julia registries
  for `fixtures/julia-app` and `fixtures/corpus/julia-pkg`. `.gitignore` ignored
  every `.slopwright/` directory rather than the one this repository generates at its
  root; the rule is now anchored. (15.1.2)
- Both were found by unzipping the bundle and running the suite from a clean clone,
  which is the check the plan asks for and the one earlier runs skipped.
- This entry exists because the two commits that made those fixes edited the
  repository copy of the changelog instead of the source, so neither recorded itself.
  The fixes are real and are in those tags; only the record was missing.

## 15.1.0 - 2026-12-31

Streaming output.

### Added

- **`--json-stream`** writes one JSON document per package as it is judged, with a
  header line and a summary line around them, so a large scan never has to assemble
  the whole report document before it says anything.
- The per-package record is now one function used by both outputs, so the streamed
  document and the assembled one cannot describe the same finding two ways;
  `test/json-stream.js` compares them field for field on the same tree.
- The stream is a machine output and the only one: asking for `--json`, `--sarif`,
  `--junit`, `--html`, `--gitlab` or `--summary` beside it is a refusal rather than
  two documents interleaved on one stream.

## 15.0.0 - 2026-12-31

`report --merge` is the CI-matrix report command, and block 5 is done.

### Added

- **Any mix of formats merged.** Each input is read by its content rather than its
  name: a slopwright JSON report, a SARIF document, a GitLab Code Quality report or a
  JUnit XML document. Every source is normalised into the same finding shape, and the
  merge says which format each file was read as.
- **Every surface written from the merged answer**: `--json`, `--html`, `--sarif`,
  `--junit`, `--junit-rules`, `--gitlab` and `--summary`, using the writers the scan
  uses rather than a second set that could drift.
- **Findings are deduplicated across roots** and the worst verdict is the one that
  survives, which is what a matrix of six jobs needs to say.
- A file that is not a report is refused by name instead of being merged as an empty
  one, and `test/report-merge-formats.js` merges three projects times two formats and
  checks that the GitLab fingerprints are the ones the single runs produced.

## 14.7.0 - 2026-12-31

The HTML page answers what is blocked in one file.

### Added

- **A "Blocked, by file" section**: one section per file with a finding, an index of
  links to them, and the filtering done with `:target` in CSS. Still no scripts and
  no external assets; a browser without `:has` shows every section, which is the same
  information unfiltered.
- **A print stylesheet**: on paper every file section is shown and the screen-only
  index and bar are dropped, so the page reads as a document when it is printed.
- `test/html-page.js` checks the shape of the page: no script tag, no inline handler,
  no URL that leaves the file, every section linked, `:target` and the print rules
  present, and the blocked name under the file it is in.

## 14.6.0 - 2026-12-31

SARIF baseline state.

### Added

- **`--sarif-baseline <file>`** marks every SARIF result `baselineState: new` or
  `unchanged` against a baseline. Code scanning re-raises everything it sees, so a
  team that already accepted a name reads the same alert every week and stops reading
  any of them; this is the field that stops that.
- **The baseline stays the tool's own file.** The same `{names: [...]}` shape
  `--baseline` reads, read by the same parser, so the two cannot disagree about what
  has been accepted.
- **No baseline, no claim.** Without the flag the field is absent rather than
  guessed, and a baseline that cannot be read is a refusal rather than a run that
  quietly had no baseline.

## 14.5.0 - 2026-12-31

JUnit, seen as rules.

### Added

- **`--junit-rules [file]`** writes the same run as one test case per rule in the
  catalogue (default `slopwright-rules.xml`), with one stable class name
  (`slopwright.rules`). A rule that fired is a failing case naming the packages it
  fired on; a rule that did not fire is a passing case that is still there, so the
  set of cases is the same on every run and a CI can trend rules rather than file
  names.
- The per-finding document is unchanged beside it, and asking for both writes two
  files rather than one document with two shapes.
- `test/junit-rules.js` runs the same tree twice and compares the class names and
  case names, which is the whole property this view exists for.

## 14.4.0 - 2026-12-31

The pull-request summary fits on a screen.

### Changed

- **`--summary` leads with the counts and the blocked names**, then puts every other
  name behind one collapsed `<details>` block. A two-hundred-row table on a pull
  request is a table nobody reads, and the names somebody has to fix were somewhere
  in the middle of it.
- A clean tree still collapses its names, so the first screen stays two lines and a
  count; a tree with nothing blocked has no blocked section at all.
- `test/summary-markdown.js` renders a fixture of two hundred findings and checks the
  first screen, the block, and that no blocked name is repeated inside it.

## 14.3.2 - 2026-12-31

A first run says something, and `slopwright demo` shows a finding.

### Added

- **`slopwright` with no arguments** prints an orientation instead of the whole help
  page: what the tool does, the three commands worth knowing first (`check`,
  `explain`, `demo`), and where the rest is written down. `--help` is unchanged and
  still the full list.
- **`slopwright demo`** checks the bundled demo app with the answers shipped with
  the tool: four blocked names across four ecosystems, no network, no setup, and
  nothing written in the directory it was run from.
- The help page now documents the flags the last few versions added
  (`--policy-bundle`, `--policy-key`, `--family`, `--azure-summary`, `--owner`,
  `--ticket`, `--from-baseline`, `--against-baseline`, `--with`).

## 14.3.1 - 2026-12-31

The front page stops contradicting the tool.

### Fixed

- **README** said the tool checks "npm, PyPI, crates.io or the Go module proxy"
  while it reads sixteen registries. It now says sixteen and names them.
- **`docs/PERFORMANCE.md`** cited 4.0.0 and 8.7.0 on a package whose version was
  10.0.1. It no longer carries a version number at all: the envelope is measured
  with the release it ships in, whatever that release is.

### Added

- **`test/doc-versions.js`**: a document that claims a version for this tool must
  claim the version in `package.json`, and the front page must count the registries
  the tool actually reads. It skips shell examples (`git commit -m "slopwright
  1.0.0"` is a placeholder) and the changelog, which names every past version on
  purpose, and it checks that its own matcher catches a stale claim.

## 14.3.0 - 2026-12-31

Bitbucket Code Insights.

### Added

- **`--format bitbucket [--out <file>]`** writes the report Bitbucket reads: type,
  result, typed data rows and one annotation per finding, each with a stable
  `external_id` so a second pipeline updates the annotation instead of adding a copy.
- **More annotations than one request accepts becomes more than one file.** The API
  takes 100 per request, so 250 findings are written as a report plus two more pages,
  and the run says how many files it wrote rather than truncating quietly.
- A writer, not an uploader: the tool writes files and stops, so a pipeline step
  posts them with whatever token that project uses. Nothing here needs one.

## 14.2.0 - 2026-12-31

Azure DevOps: logging commands and a build-page summary.

### Added

- **`--format azure`** writes `##vso[task.logissue ...]` lines, so a blocked name
  appears on the build page rather than in a log nobody opens.
- **`--azure-summary [file]`** writes the summary the task UI shows: counts first,
  then the blocked names with where they were found.
- **The escaping is the feature.** `%`, `\r`, `\n`, `]` and `;` are escaped in every
  value, `%` first so the escapes are not doubled, and `test/azure.js` runs a finding
  whose name and reason carry all five through the writer.

## 14.1.0 - 2026-12-31

The GitLab Code Quality report.

### Added

- **`--format gitlab`** writes the report GitLab reads: one entry per finding, with
  `description`, `check_name`, `severity`, a `location` and a fingerprint.
- **The fingerprint is derived from the name, the rule and the ecosystem**, and from
  nothing else. Not the file, not the line, not the clock: a fingerprint that moved
  every run would show the whole codebase as new on every pipeline, which is the same
  as showing nothing.
- Entries are sorted by fingerprint, so two runs of the same tree write the same bytes,
  and `test/gitlab.js` compares them byte for byte.

## 14.0.0 - 2026-12-31

A policy bundle, and the end of block 4.

### Added

- **`slopwright policy bundle <policy> --out <dir> [--with <file>...]`**: a policy,
  its baselines, its keys and a signature if it has one, as one directory with a
  `manifest.json` naming every file, its role, its size and its SHA-256.
- **`--policy-bundle <dir>`** applies the whole thing with one flag, and the bundle
  is verified against its manifest before a single setting is read. A file that
  changed since the bundle was made is refused, by name:
  `slopwright.policy.json has changed since the bundle was made`.
- **No manifest is a refusal**, not a half-read policy, and a bundle version this
  tool does not know is refused the same way a policy version is.
- `test/policy-bundle.js` builds a bundle from a policy and a baseline, applies it
  to three projects, and compares the resolved settings and every verdict to the
  same settings written inline; then tampers with one file and expects the refusal.

## 13.9.0 - 2026-12-31

A policy can carry examples, and they are run.

### Added

- **`examples`** in a policy: a name, the verdict it should get, and optionally the
  ecosystem and why. Each one is validated where the policy is read, so a typo in an
  expectation is refused rather than silently skipped.
- **`policy test <file>`** runs them against the rule engine with the network off:
  the answers come from the cache and the bundled snapshot, never from a registry,
  so the same policy gives the same result on every machine and in CI.
- **The rules map is applied the way a scan applies it**, so an example proves what
  a build would actually do: a rule set to `off` makes the finding go away, and the
  report says the policy did it.
- A policy with no examples is a refusal, because a test suite with no tests is not
  a suite that passed.

## 13.8.0 - 2026-12-31

Signed policies.

### Added

- **`--policy-key <public key>`** checks a detached signature beside the policy
  (`<policy>.sig`) over the canonical policy JSON: sorted keys, no whitespace. An
  editor that only reformats the file does not break the signature; an edit that
  changes a setting does.
- **Three answers, kept apart.** `verified`, `unsigned` and `unknown` are different
  facts. Unsigned is the state of a policy that predates signing and is never
  reported as invalid; signed with no key given is `unknown`, which says the check
  was not made rather than that it passed.
- **An invalid signature is a refusal**, in the linter and in a scan: a policy that
  does not match the signature beside it is not applied to a build.
- Ed25519, RSA and ECDSA all work, through Node's own crypto and no dependency.

## 13.7.0 - 2026-12-31

What a policy change does to the names already accepted.

### Added

- **`policy diff a.json b.json --against-baseline <file>`**: the diff a reviewer
  actually needs, which is whether the names they signed off last month are still
  accepted after this change. It names the ones that would no longer be accepted,
  and says so plainly when none would.
- **A lapsed waiver is not an acceptance.** An entry whose date has passed was not
  protecting the name before the change either, so the diff does not report it as
  something the change lost.
- The same answer as JSON (`accepted`, `unaccepted`, `stillAccepted`,
  `newlyAccepted`), and `test/policy-diff-baseline.js` checks a baseline of ten
  accepted names against a change that un-accepts two.

## 13.6.0 - 2026-12-31

A rule can say it has a replacement.

### Added

- **`deprecated: { replacement, since }`** on a rule in the catalogue, written into
  `data/rules.json` by the same generator as the rest of it. A policy naming a
  deprecated rule warns in `policy lint` with the replacement named, so a
  superseded rule reads as "use this one" rather than as a rule that stopped
  firing.
- **The catalogue is an argument to the linter**, so the warning is proved against
  an injected catalogue rather than by inventing a deprecated rule in the shipped
  list. No rule in the shipped catalogue is deprecated today, and
  `test/rule-deprecation.js` asserts exactly that, so the flag cannot appear by
  accident and the mechanism is not a claim.
- A policy naming a rule the catalogue does not hold at all is still refused where
  it is read: the older promise, unchanged.

## 13.5.0 - 2026-12-31

A baseline becomes dated waivers.

### Added

- **`policy init --from-baseline <file> --owner <name>`** turns a baseline into a
  policy whose `ignore` list carries every name the baseline accepted, each with a
  reason, an owner and a date. The baseline's own reason and date are kept; a name
  with neither gets a reason that says where it came from and a date 90 days out
  (`--until` overrides).
- **No owner is a refusal**, not a blank field: a waiver with nobody's name on it
  is the failure this command exists to fix, so it exits 2 and writes nothing.
- The file it writes is validated against the policy schema before it exists, and
  `test/policy-baseline.js` round-trips it: the names the baseline accepted are the
  names the policy waives, and the linter reads the result clean.

## 13.4.0 - 2026-12-31

Waiver budgets: a cap on how much a policy tolerates being ignored.

### Added

- **`waiverBudget`**, a count per ecosystem plus an optional `total`. Going over
  it exits 2 in `policy lint` and in a scan, with the count and the cap named:
  `over the waiver budget: 2 npm waiver(s), cap 1 - a policy everyone waives is
  not a policy`.
- **Counted from the resolved policy**, so a chain that spreads its waivers
  across three files is judged as the one list it becomes rather than as three
  files each under the cap.
- A budget naming something that is not an ecosystem this tool reads is refused
  where it is read, rather than being silently ignored.

## 13.3.0 - 2026-12-31

Waivers with owners: a silence is somebody's decision.

### Added

- **`owner` and `ticket` on an ignore entry**, and `ignore add --owner --ticket`.
  The reviewer who took the decision and where it was taken are written next to the
  reason and the date, so a waiver has a person behind it.
- **`policy lint` judges every waiver** and names the ones that fail: no reason, no
  expiry, no owner, and an expiry that has passed. A waiver with all four lints
  clean, and the line says what makes it complete.
- A policy linted on its own (`--policy-file`) reports the same waivers, from the
  same function the linter uses, so the two cannot disagree.
- An expiry that has passed is reported once: in the linter it is the date check's
  line, and a policy linted alone says it in the waiver line.

## 13.2.0 - 2026-12-31

Policy versions: the document says which shape it is.

### Added

- **`policyVersion`** in a policy file, and in `schema/policy.schema.json`. A
  version this tool does not know is a refusal, in the linter and in a scan:
  `policy x.json is version 2, and this tool reads version 1: upgrade slopwright
  rather than having it guess at a shape it does not know`.
- **A file that says nothing is read as version 1**, the only shape this tool
  knows, and both the linter and a policy linted on its own say that it was read
  that way rather than written that way.
- `policy lint` reports the document version as its own check, next to the
  extends chain.

## 13.1.0 - 2026-12-31

Policy inheritance: one policy, many repositories.

### Added

- **`extends`** in a policy file: a local path, resolved from the file that names
  it, flattened before anything reads the policy. A child wins on every key it
  sets, `ignore`, `ignorePaths` and `scopes` are joined rather than replaced, and
  `rules` and `feeds` are merged key by key.
- **A cycle is refused by name**: `policy cycle: a.json -> b.json -> a.json`,
  with the files in the order they were followed, rather than a stack trace.
- **A missing parent names both ends**: the file that is not there and the file
  that extended it.
- **`policy lint` prints the chain and the flattened result**, and a policy linted
  on its own says whether it extends anything at all. The checks below the chain
  read the flattened policy, which is what a scan would follow.

## 13.0.0 - 2026-12-31

One page for one name, and the block is proved.

### Added

- **`slopwright explain --family <name>`**: every fact this tool holds about a
  name on one page - the registry's answer and which surface gave it, the verdict
  and the rule behind it, the family of names one edit away, the nearest popular
  names, and what the recorded snapshot remembers. `--json` gives the document
  the page is rendered from.
- **Every claim names its field.** A page line carries the path it was read from
  (`popular.weekly`, `recorded.maintainers`), and the value is read from the
  document at render time, so a claim with no field behind it prints
  `(not recorded)` rather than a stale sentence.
- **Twenty golden pages** checked in at `test/fixtures/pages/`: the corpus's
  most-depended names, topped up with the fixtures' most-depended names because
  the corpus itself names fifteen distinct packages. `test/family.js` re-renders
  each page, compares it to the checked-in one, and checks every claim against the
  field it names.
- The page states its own limits: no code scanning, no vulnerability data, and no
  sentence about anybody's intent.

## 12.9.0 - 2026-12-31

The evidence budget: every finding says where it came from.

### Added

- **`evidence.source`, `evidence.endpoint`, `evidence.fetchedAt`** on every finding.
  The source is the surface that answered: `registry`, `cache`, `snapshot`, the
  `bundled` popular list, the `manifest`, a `lockfile` or a `feed`. The endpoint is
  the registry base that answered, and a cached answer carries the time it was
  recorded rather than the time of this run.
- **Attached in one place**, after every rule has run, so a new rule cannot forget:
  `src/evidence.js` stamps the answers and then refuses to let a finding through
  without one. A run that cannot say where an answer came from exits 2 instead of
  printing it.
- The schema requires all three, and `test/evidence.js` proves both halves: a real
  scan carries them, and a finding with the field deleted is caught before it is
  printed.

## 12.8.0 - 2026-12-31

Registry signatures, checked with Node's own crypto.

### Added

- **npm's `dist.signatures` are verified** against the keys npm publishes at
  `/-/npm/v1/keys`, over the message npm signs (`name@version:integrity`). One key
  request answers for the whole scan, and it is only spent when some release in
  the scan actually carries a signature.
- **Three answers, kept apart.** `verified`, `unsigned` and `unknown` are
  different facts: unsigned is the normal state of most of the registry and is
  never a finding; an unknown key id is a question nobody answered, not a bad
  signature.
- **`invalid-signature`** (block) is the one case where the bytes do not match
  what was signed: the registry served a release its own key does not vouch for.
- No dependency enters the tree: `crypto.verify` with the published SPKI key.

## 12.7.0 - 2026-12-31

Deprecation and yanks: the name is right and the release is not.

### Added

- **`deprecated-version`** (npm) and **`yanked-release`** (PyPI, crates.io). A pin
  that resolves to a release the publisher marked deprecated, or the registry
  took out of circulation, is a warning about the version and never an error
  about the name.
- **The date the registry publishes, named as such.** crates.io records the yank
  in the version's audit trail, so that date is carried. npm publishes no
  deprecation date and PyPI no yank date, and the finding says so instead of
  printing a publish date as if it were the yank.
- **`cargoVersion` and `pypiVersion` now go through the configured endpoint**, so
  a project pointing either registry at a mirror has its version questions
  answered there too.
- A name the registry does not know stays a name finding: the release rules never
  fire for a version that does not exist, and the test asserts it.

## 12.6.0 - 2026-12-31

Install scripts: information, never a verdict.

### Added

- **Every name now carries an install-script answer** in `evidence.installScript`:
  `present`, `none` or `unknown`. npm publishes `preinstall`/`install`/
  `postinstall` in its packument, and crates.io lists `build.rs` among a
  version's notable files, so both are read rather than guessed at.
- **Unknown is a real answer.** PyPI and the other registries publish no such
  flag, and a crate whose answer carries no file list is reported as unknown
  rather than assumed clean. The line in the report says how many names nobody
  could answer for.
- **No verdict moves.** A package with an install script is exactly as clean as
  one without: native modules and build steps are ordinary, and a report that
  called every one of them a finding would be noise.

## 12.5.0 - 2026-12-31

Cross-ecosystem squatting: what the other registries say about a popular name.

### Added

- **`--cross-ecosystem`** (or `"crossEcosystem": true`). For a name that is
  popular in its own ecosystem, ask the other two registries whether they hold
  the same name, when it was claimed, and who publishes it. The finding is a
  warning at most, it names both account sets, and it says what it cannot see:
  intent is not observable.
- **A warning needs all three facts.** The other registry holds the name, it has
  held it for less than six months, and the accounts it publishes are not the
  accounts publishing it here. Any one missing and the answer is evidence with
  no verdict change.
- **PyPI is recorded, never compared.** PyPI publishes an author email rather
  than an account list, and an email beside an npm login is not proof of two
  people. The evidence says the accounts were not compared instead of guessing.
- The pass is opt-in because it costs a request per registry per name; a scan
  that was not asked for it does not pay for it, and `test/cross.js` asserts
  that the other registries are never contacted without the flag.

## 12.4.0 - 2026-12-31

Typosquat families: a hint that names the family, not one name.

### Added

- **`data/families.json`**, built by `scripts/families.js`: the popular lists
  clustered once by edit distance, 48 families across npm, PyPI and crates.io.
  Every member is a name on the list it came from, and the test fails if the
  shipped file drifts from the clustering.
- **The hint names the family.** A typo one edit from `ext` now reads
  `did you mean ext? (one of 3 names one edit apart in the same family: ext,
  next, nuxt)`. A family is a fact about the list, not a judgement about a
  package, and the sentence says that rather than implying three accusations.

## 12.3.0 - 2026-12-31

Attestation per version, in the two ecosystems that publish one.

### Added

- **PyPI attestations are read** from PyPI's integrity API for the version in
  play, next to npm provenance, which was already there.
- **`attestation` policy.** `"attestation": ["name"]` or `"attestation":
  "require"` in the config asks the question for chosen names, and a release
  without an attestation becomes a warning. `--require-provenance` still asks for
  every name.
- **crates.io is not blamed for a mechanism it does not have.** No attestation
  rule fires there, and the run says the question does not apply instead of
  reporting an absence as a fault.
- Proved with recorded answers per case: attested, unattested, and the ecosystem
  where the question does not apply (`test/attestation.js`).

## 12.2.0 - 2026-12-31

Maintainer sets: an account added is its own finding.

### Added

- **`maintainer-set-changed`.** The maintainer set is compared between the
  shipped snapshot and the live answer, and a set that gained an account with
  nobody removed is reported as its own rule. That is what a takeover usually
  looks like; the existing `maintainer-changed` still covers the swap, and the two
  stay apart so a reader knows which happened.
- `src/maintainers.js` now keeps the set as well as the diff (`setDiff`,
  `setReason`), and the reason names the size change (`2 -> 3`) and who was added.
- npm only, and said plainly: it is the ecosystem whose registry publishes a
  maintainer list in the answer this tool already fetches. PyPI, crates and the
  rest would need a second request each, and this version does not make it.

## 12.1.0 - 2026-12-31

Dependency confusion: a private scope is only private if nobody else holds the name.

### Added

- **`dependency-confusion`.** Every name a feed answers for, and every name in a
  scope the project declares private, is also asked about on the public registry.
  When the public registry holds it too, the finding is a block that names both
  sources and says when the public name was claimed. A private-only name is
  neither judged as a public package nor reported as missing, which is what the
  old private-scope skip did.
- The question is asked with `npmPublic`, which goes to the public endpoint
  whatever the feed settings say: a feed that answers for a scope is exactly the
  thing that hides the other answer.
- Proved with a stand-in server that answers for a private and a public endpoint
  at once, in `test/confusion.js`.

## 12.0.0 - 2026-12-31

The block proved: sixteen ecosystems, and a matrix a reader can check.

### Added

- **`slopwright ecosystems`** prints every ecosystem with the registry that
  answers, the files the reader understands, whether `--fix` can write there, the
  corpus project that proves the reader and one honest note. `--json` returns the
  same matrix as data.
- **`docs/ECOSYSTEMS.md`** carries the same table, generated from
  `src/ecosystems.js` by `scripts/ecosystems.js`.
- The proof this block asked for is two tests: the matrix, the docs page, the
  endpoints, the corpus projects and the fixtures must agree or the suite fails,
  and one run over every corpus project must name the ecosystem on every finding.
  That run covers all sixteen: cargo, cocoapods, conda, cran, go, hackage, hex,
  julia, maven, npm, nuget, packagist, pub, pypi, rubygems, swift.

## 11.9.0 - 2026-12-31

Conformance: sixteen ecosystems, one table, one test.

### Added

- **`src/ecosystems.js` is the ecosystem table**: for each of the sixteen
  ecosystems it names the registry that answers, the endpoints, the files the
  reader understands, the corpus project that proves the reader, the fixture that
  proves a finding, whether `--fix` can write there, and one honest note.
- **`data/ecosystems.json`** is generated from that table by
  `scripts/ecosystems.js`, and `test/ecosystems.js` fails if the two drift, if an
  ecosystem has no corpus project, no fixture, no endpoint the registry knows, or
  if a rule can fire in an ecosystem the table does not carry. Renaming
  `fixtures/pub-app` makes the suite fail with `pub has a fixture at
  fixtures/pub-app`; the check was run both ways before this was committed.

## 11.8.0 - 2026-12-31

R and CRAN: archived is not missing.

### Added

- **`renv.lock` is read.** A package whose `Source` is a repository is a CRAN
  name; a GitHub, Bioconductor or local source is classified as a source and not
  looked up.
- **Three answers, not two.** The CRAN index (`src/contrib/PACKAGES`, 26,240
  packages) answers for a current package; a name it does not hold is asked about
  once in the archive, and an archived package is a `warn` that says it installs
  from the archive; only a name that is in neither is a `block`. Calling an
  archived package missing would send somebody to fix something that is not
  broken.
- An R project joins the corpus (`fixtures/corpus/r-analysis`), and
  `fixtures/renv-app` produces all three answers plus a GitHub source.

## 11.7.0 - 2026-12-31

Conda, and the shadowing rule made explicit.

### Added

- **`environment.yml` is read.** A conda name is checked against conda-forge on
  anaconda.org; the names under a `pip:` sub-list are checked against PyPI,
  because that is what they are.
- **conda names and PyPI names are never compared.** A PyPI package that is not a
  conda package blocks in a conda environment and the tool does not add "but it is
  a PyPI package", and it never suggests a PyPI name for a conda one: the two
  namespaces look the same and are not, and a suggestion across them is confident
  nonsense. A test fails if that wording ever comes back.
- A conda environment joins the corpus (`fixtures/corpus/conda-env`), and
  `fixtures/conda-app` holds a real conda name, an invented one, a PyPI-only name
  and a `pip:` sub-list.

## 11.6.0 - 2026-12-31

Julia: the name and the UUID are two questions.

### Added

- **`Manifest.toml` is read** for Julia names, with the UUID each entry pins.
- **Two findings, kept apart.** A name the General registry does not hold is
  `not-on-registry`. A name it holds at a different UUID than the manifest pins is
  `uuid-mismatch`, which a name check cannot see and which is exactly what a
  name-keyed registry gets wrong. Neither is reported as a typo.
- **`slopwright update-db julia`** writes `.slopwright/julia-registry.json` from
  the General registry's `Registry.toml`: 15,145 packages on 2026-12-31. No
  registry is exit 2 naming the file it wanted; `--julia-index` and
  `SLOPWRIGHT_JULIA_INDEX` point a run at another one.
- A Julia project joins the corpus (`fixtures/corpus/julia-pkg`), and
  `fixtures/julia-app` produces each finding.

## 11.5.0 - 2026-12-31

Hackage and Stack: with no index, a refusal.

### Added

- **`stack.yaml.lock` and `.cabal` files are read** for Haskell names, in both
  lock shapes (`hackage: name-version@sha256:...` and the `name:`/`version:`
  pair).
- **`slopwright update-db hackage`** writes the Hackage index
  (`.slopwright/hackage-index.txt`, one name per line) from
  `hackage.haskell.org/packages/names`, read as the `/package/<name>` links on
  that page: 19,975 names on 2026-12-31.
- **A name the index holds passes; a name it does not hold is unchecked, never
  missing**, because the index says what exists and not what does not. A run with
  no index at all exits 2 and names the file it wanted, with the command that
  writes it. `--hackage-index` and `SLOPWRIGHT_HACKAGE_INDEX` point a run at
  another index.
- A Haskell project joins the corpus (`fixtures/corpus/haskell-cli`) with its own
  index slice, and `fixtures/haskell-app` proves an index hit and an index miss.

## 11.4.0 - 2026-12-31

CocoaPods.

### Added

- **`Podfile.lock` is read** and each pod is checked against the CocoaPods
  trunk, one pod per request. A subspec (`Alamofire/Core`) is read as its pod. A
  pod nobody could ask about is unchecked with the reason, never missing: the
  tool's own cache is the local cache, so a cold one costs time and never
  produces a false block.
- An iOS app joins the corpus (`fixtures/corpus/ios-app`), and
  `fixtures/pod-app` proves an invented pod blocks.

### Not done, and why

- The plan asked for a shipped slice of the CDN index. The CDN's shard files
  concatenate the last version of one pod with the name of the next
  (`AsciiNumberTools/0.0.2AuroraIMUI/0.1.0/`), so a naive reader invents names and
  drops real ones. Shipping a mis-parsed index would produce exactly the false
  "does not exist" this block exists to prevent, so the trunk API answers per pod
  instead and the shipped index was dropped rather than faked.

## 11.3.0 - 2026-12-31

Swift Package Manager: the repository is the registry.

### Added

- **`Package.resolved` is read**, both the v1 (`object.pins[].package` +
  `repositoryURL`) and the v2/v3 (`pins[].identity` + `location`) shapes.
- **The lookup asks the repository for its tags**, because there is no package
  registry to ask. A pin whose repository is missing blocks; a repository with no
  tags warns; and a host that refuses (a 403, a rate limit) is reported as
  unchecked with the HTTP status in the reason, so a throttled scan can never
  read as a clean one. A pin that is not a github repository is unknown and says
  why, rather than being guessed at.
- A Swift package joins the corpus (`fixtures/corpus/swift-cli`), and
  `fixtures/swift-app` holds a real pin, an invented one and a rate-limited one.

## 11.2.0 - 2026-12-31

Elixir and Hex.

### Added

- **hex.pm is the tenth registry.** `mix.lock` is read as a documented subset of
  Erlang term syntax (`{:hex, :name, "version", ...}`), a `:git` or `:path`
  dependency is a place rather than a package, and a lock with no entry the
  reader recognises is refused with exit 2 instead of being read as empty.
  `mix.exs` declarations are read too, including `only: :test` ones.
- A Phoenix app joins the corpus (`fixtures/corpus/phoenix-app`), and
  `fixtures/hex-app` proves a missing name blocks while a real one passes with
  its pinned version.
- `data/top-hex.json` lists the packages a Phoenix or Ecto project usually
  depends on. hex.pm's API exposes no download count, so every entry carries 0
  and the file does not claim a ranking.

## 11.1.0 - 2026-12-31

Dart and Flutter.

### Added

- **pub.dev is the ninth registry.** `pubspec.yaml` and `pubspec.lock` are read,
  a name is checked against `pub.dev/api/packages/<name>`, a pinned version is
  checked against the versions pub.dev publishes, and a one-edit name blocks with
  the name it meant (`dioo` -> `dio`). A `path:`, `git:` or `sdk:` dependency is a
  place, not a pub.dev name, in both the short and the long form.
- `data/top-pub.json` carries 66 packages with their like counts, read from
  pub.dev's score API. pub.dev publishes no download count, so likes stand in as
  the audience proxy, and the file says so.
- A Flutter app joins the corpus (`fixtures/corpus/flutter-app`), and a fixture
  with a planted typo (`fixtures/pub-app`) proves the block.

## 11.0.0 - 2026-12-31

The block proved: the version question on its own.

### Added

- **`slopwright resolve [path]`.** From the manifest alone, whether every range
  has a published version that satisfies it. It reads the same scan `check`
  reads, so the two commands cannot disagree about a version, and it writes a
  schema-pinned document (`schema/resolve.schema.json`) with one reason per
  range: satisfied, failed with the spec that caused it, or not checked. Exit 0
  when every range resolves, 1 when one cannot, 2 when one was never checked.
- The proof this block asked for is a test: across the nine corpus projects,
  every `resolve` failure is a name `check` also blocks, and a version a project's
  own lock contains is never reported as a failure.

## 10.9.0 - 2026-12-31

A spec that names a place is classified, not looked up.

### Added

- **Local and VCS sources are classified.** `git+`, `github:`, `ssh:`, `file:`,
  `link:`, `portal:`, `workspace:`, `catalog:` and relative paths are counted by
  class in the summary (`3 spec(s) skipped, not from a public registry: 1 git
  source, 1 local path, 1 workspace link`), and none of them reaches a registry.
  A `-e` / `--editable` requirement and a `git+` requirement line are classified
  the same way.
- **`[tool.uv.sources]` and poetry's inline `{ git = ... }` / `{ path = ... }`
  tables are read as sources.** A name the source table points somewhere is not a
  PyPI name, whatever the dependency list says about its version.

## 10.8.0 - 2026-12-31

A lock entry that records nothing about what was downloaded.

### Added

- **`missing-integrity`.** A `package-lock.json` entry or a `yarn.lock` block
  with no `integrity` and no `resolved` is reported as a `warn`: the lock was
  written by hand, or by something that is not the package manager. The sentence
  says that and stops there, and a test fails if it ever grows a word like
  "tampered", "malicious" or "compromised": what was observed is an incomplete
  lock, not a bad package.

## 10.7.0 - 2026-12-31

A dev dependency that is wrong is a different problem from one that ships.

### Added

- **The dependency kind travels with the finding.** Every occurrence carries the
  field it came from (`dependencies`, `devDependencies`, `peerDependencies`,
  `optionalDependencies`, `overrides`, `resolutions`, `pnpm.overrides`,
  `replace`, `requirements`, `import`), the JSON carries `kinds` on the package
  and `kind` on the occurrence, and the report tags anything that is not a plain
  shipping dependency: `BLOCK expresss npm ... [devDependencies]`.
- **`dev` policy.** `"dev": "warn" | "block" | "off"` decides what a dev-only
  finding is worth. The same name blocks in `dependencies` and warns in
  `devDependencies`, and `dev: off` reports the name as accepted with the reason
  rather than dropping it in silence.

## 10.6.0 - 2026-12-31

bun writes two lockfiles and only one of them can be read.

### Added

- **`bun.lock` is read**, entry by entry, so a name that reached bun's lock is
  judged like any other.
- **`bun.lockb` is refused by name.** The binary format is detected by its first
  bytes and the run exits 2 saying which file and what to do
  (`bun install --save-text-lockfile`). A binary lock read as an empty one would
  make every name in the project read as unverified with no explanation.

## 10.5.0 - 2026-12-31

The version in a pnpm monorepo lives in the workspace file.

### Added

- **`catalog:` is resolved through `pnpm-workspace.yaml`.** The dependency is
  judged against the version the catalog pins, so a monorepo's real packages are
  checked instead of skipped, and a name pinned by the catalog is still caught.
  A `catalog:` entry the workspace file does not pin is skipped and counted, with
  the reason, rather than read as a range that contains a colon. A plain
  `workspace:` dependency stays the project's own package.

## 10.4.0 - 2026-12-31

A peer range is the one constraint that can make a correct name unusable.

### Added

- **`unsatisfiable-peer`.** A `peerDependencies` entry that the locked tree does
  not provide blocks, with the range and the reason, instead of being reported as
  a typo. The name is right; the tree is wrong, and saying which is the whole
  point. It is only claimed when a lockfile is present, because without one there
  is no evidence about what the tree contains, and a library's own peer list is
  normally absent from its own checkout.

## 10.3.0 - 2026-12-31

Overrides are what the install actually gets.

### Added

- **pnpm `overrides` and composer `replace` are read**, next to npm `overrides`
  and yarn `resolutions`, each carrying the source it came from.
- **`dead-override`.** An override that forces a name nothing in the project
  depends on is a `warn`: the dependency it was written for is gone and the
  override stayed. A name that is blocked keeps its block, because that is the
  finding that stops an install.

## 10.2.0 - 2026-12-31

Stop blocking what is not a package, and read the files a wrong name travels
through.

### Added

- **Prose, agent files and workflows are read.** `README.md`, `AGENTS.md`,
  `CLAUDE.md`, `SKILL.md`, `.cursorrules`, `.mdx`/`.mdc`, shell scripts,
  `Dockerfile` and `.github/workflows/*.yml` are scanned for install commands
  (`npm i/install/add`, `npx`, `pnpm`, `yarn add`, `bun`, `pip install`, `uv`,
  `uvx`, `pipx`, `poetry`, `pdm`, `cargo add`, `go get`, `gem install`,
  `bundle add`). Only fenced blocks, inline code spans, `run:` steps and `RUN`
  lines count, so a changelog's prose is not read as a dependency. A name found
  only in prose is a `warn` and says so (`documented command, not a manifest`);
  `"prose": "block"` in the config makes it gate.
- **`low-adoption`.** A package that exists, is under a year old and has under a
  hundred downloads a week is a `warn`. This is the shape of a registered
  hallucination, and it is why `react-codeshift` is no longer reported as fine.
  npm only: PyPI publishes no download counts, and a rule that guessed is worse
  than a rule that stays where the evidence is.

### Fixed

- **A spec that does not resolve through a public registry is skipped, not
  looked up.** `workspace:`, `file:`, `link:`, `portal:`, `catalog:`, `git+`,
  `github:`, `http(s):` and relative paths are counted in the summary
  (`N spec(s) skipped: not from a public registry`) instead of being sent to a
  registry and reported as a name that does not exist. An npm alias
  (`"@acme/core": "npm:@acme/core@^2.0.0"`) is checked under the name that
  installs.
- **`tsconfig.json` / `jsconfig.json` path aliases are the project's own names.**
  `@components/Header` and `@/lib/x` are no longer reported as packages.

## 10.1.0 - 2026-12-31

A repair is written only when the evidence proves it, and the import names that
are not package names get their real name back.

### Fixed

- **`--fix` no longer writes a wrong name.** A teardown run against a real project
  proposed `yaml -> yarl`, `cv2 -> uv` and `PIL -> h11`. All three targets are real
  and unrelated, so the install would have succeeded and the code broken later.
  `planFixes` now writes a name only when all of this holds: the rule that found it
  is `not-on-registry` or `security-holding`; exactly one popular name is one edit
  away; the runner-up is not as close; the candidate has a real audience; and the
  name is at least five characters. Anything else is refused out loud, as
  `NO FIX  <name>  needs a human: <reason>`, and the refusal is data in `--json`
  (`refused[]`, `fixable: false`). `expresss`, a package of its own, is no longer
  rewritten to `express`: a name that exists is never rewritten by distance.
- **Import names are read as import names.** `data/aliases.json` maps a Python
  module to the distribution that provides it (cv2, PIL, yaml, sklearn, bs4,
  dateutil, dotenv, serial, Crypto, fitz, jwt, OpenSSL). The finding says which
  package to install, and `--fix` writes that name. This is the only mapping
  allowed to rewrite a name that already exists.
- **"Does not exist" is cached for five minutes, not a day.** A registry can
  announce a package before its API serves it, so a day-long negative cache blocks
  a name its author published an hour ago. The TTL is now per answer: 404 for five
  minutes, 200 for a day. A pinned test entry still never expires.

### Changed

- A blocked name with no candidate at all now says so in the plan instead of being
  dropped from it.

## 10.0.1 - 2026-12-30

The repository's own CI, green for a reason.

### Fixed

- **A real defect in the tool, not only in the wiring.** On a GitHub runner the tool adds
  `::error` annotations to stdout of its own accord. `--format vscode` promises one
  `path:line:col:` line per finding, and the annotations arrived as extra lines with paths
  like `::error file=...`, so a consumer parsing the format read them as findings. A
  machine format now gets the format alone, and asking for `--format vscode` together with
  `--github-annotations` is exit 2: two outputs, one stream. The default text output still
  annotates on a runner. This is what made the `ci` workflow red on every commit: the
  format test compared four findings against eight lines, four of them annotations.
- **The action's outputs were empty when the scan failed.** A composite action stops at its
  first failing step, so reading the outputs from the scan step left `blocked` and `verdict`
  empty in exactly the case a caller needs them. The action is now two steps: the scan,
  which carries the exit code, and a report step with `if: always()` that writes the step
  summary and the outputs. `self-test.yml` now asserts the count and the verdict it gets.

### Changed

- The `slopcheck` workflow no longer scans the repository root. This repository ships
  fixtures that are broken on purpose, so a scan of `.` blocks by design and could never be
  green; the job now scans `fixtures/clean` with `--offline`, so a red build means the tool
  changed rather than that the registry had a bad minute. `self-test.yml` keeps proving the
  failing cases, each with its own assertion.
- `test/workflows.js` holds the workflows to that standard: every output the action declares
  is written by a step that runs, the workflow that must pass is pointed at a project that
  passes offline, the self-test still proves both a pass and a block with the count it
  asserts, and every workflow has a trigger and something to run.
- `test/action.js` runs every step of the composite action in order, not just the first, and
  checks that the report step succeeds after a failed scan.
- `test/format-vscode.js` gives each run its own copy of the cache, asserts the same run id
  before and after, and prints both documents when the counts disagree, so the next
  environment-dependent failure says what diverged instead of leaving a mystery.

## 10.0.0 - 2026-12-30

The contract, frozen and checked.

### Added

- `slopcheck contract` runs every command that writes JSON and validates the document
  against the schema it ships: check, explain, audit, history, merge, rules, policy lint,
  policy init and review. A schema nobody checks against real output is a document about an
  intention.
- It also reads the checked-in documents in `fixtures/contract/`: one hand-written document
  per schema version from 3 to 9, each of which the current reader must accept and upgrade.
  A reader tested only against what today's writer writes is a reader nobody can upgrade
  into.
- `contract --json` is the same reading as data, and exits 1 when the contract and the code
  disagree.

### Changed

- `schemaVersion` is 10. Every schema in `schema/` pins it, `docs/CONTRACT.md` has a
  "Schema 10" section stating what is frozen, and the merge reader accepts documents from
  schema 3 through 10.
- The first run of the new check found a real drift: `--rules-json` printed a document
  without the `generated` field its schema requires. It now carries the date of the
  catalogue it describes.
- `test/contract-freeze.js` covers the green check, the fixture set with no gap, the
  upgrade of every old document, that a document breaking its schema is caught, and the
  JSON form.

## 9.9.0 - 2026-12-30

One gate before a merge.

### Added

- `slopcheck review [path]`: check, audit and policy lint in one run, one verdict and one
  page. Each section is printed with its own state and the findings that made it fail, and
  the exit code is the worst of the three, with 2 outranking 1: "something could not be
  checked" is a worse answer than "something is wrong", because the second is at least
  known.
- `review --json` is the same reading as data, and carries the run record so the review
  names the scan it came from.

### Changed

- A repository with no lock file has nothing to audit, and that is a different fact from
  "the audit could not run". It is reported `n/a` and does not fail the review. An
  unreadable lock is still exit 2, because that is a question nobody answered.
- A policy that will not load reads as `UNKNOWN` and exits 2, never as clean.
- `test/review.js` covers the blocked tree, the clean tree, a broken policy, the JSON
  document and the run record, and a path that does not exist.

## 9.8.0 - 2026-12-30

Where every answer came from.

### Added

- `check --json` carries `provenance`: how many answers came `live`, from the `cache`, from
  the bundled `snapshot` (with its date), and how many were `refused` or timed out. A green
  scan that cannot say how much of it was fresh is a green scan nobody can audit.
- The text report says the same in one line: `answers: 12 live, 400 from cache, 3 from the
  snapshot of 2026-12-20, 1 refused`.
- `schema/check.schema.json` carries the block, so the counts are part of the contract
  rather than a note.

### Changed

- The cache-hit counter is new: before this, a scan could say what came from the snapshot
  and what was asked live, but not how much it reused from the cache, which on a warm run
  is most of it.
- `test/provenance-answers.js` covers a warm cache, the text line, a snapshot answer with
  its date, and a live answer next to a refusal from a stand-in registry in the test
  process.

## 9.7.0 - 2026-12-30

Watch mode.

### Added

- `slopcheck check --watch` scans once, then scans again whenever a file it actually reads
  changes: the manifests and lock files it already knows, `requirements*.txt`,
  `*.csproj` and `*.gemspec`. Each rerun prints a header with the time and the file that
  started it, so a screen left open says what happened and when.
- A change is debounced by 250 ms, because one save can write several files and one scan
  per burst is what a person wants.
- The last report stays on screen; nothing is written to disk, and ctrl-c stops it with a
  line that says so.

### Changed

- A change to a file the tool does not read does not start a scan: a watcher that fires on
  every save is a watcher people turn off.
- `--watch` with `--json` or `--json-file` is exit 2. A watch loop prints one report per
  run, and a JSON consumer reading a stream of documents fails on the second one.
- `test/watch.js` starts the watcher for real: it checks the first scan, a manifest change
  and the rerun that follows it, that a README change starts nothing, and the JSON refusal.

## 9.6.0 - 2026-12-30

A scheduled run with a memory of its own.

### Added

- `slopcheck monitor --state <file>`: the monitor keeps the findings it has already
  reported and the date it first saw each one, in a state file of its own, rather than
  reading the last entry of a bounded history. The first run records what is there and
  passes; after that only a finding that was not there last time fails the run.
- A finding that is no longer found is reported `GONE` and dropped from the memory, so a
  fixed problem does not haunt the state file for ever.
- The state is written whole through a temporary file and renamed: a run killed mid-write
  leaves the previous state, not half of a new one.

### Changed

- A state file nobody can read is exit 2 before the scan, and is left exactly as it was.
  Reporting every finding as new, or none, would both be a lie.
- `--state` with `--history` is exit 2: one run keeps one memory.
- `test/monitor-state.js` covers the first run, the second run of the same tree and its
  preserved dates, a genuinely new finding, a resolved one, a corrupt state file, the
  two-memory refusal, and an unchecked name on a first run.

## 9.5.0 - 2026-12-30

The same inventory in SPDX.

### Added

- `--sbom-format spdx` writes an SPDX 2.3 document from the same scan that wrote the
  CycloneDX 1.5 one: a package per result with its purl as an external reference, the
  verdict and the files it was declared in as the package comment, and one DESCRIBES
  relationship per package.
- SPDXIDs are derived from the ecosystem and the name, then made unique. Two names that
  reduce to the same slug (`a/b` and `a-b` in composer, for instance) must not collide, and
  a hand-rolled id collides.

### Changed

- `--sbom-format` defaults to `cyclonedx`, so a script that passes only `--sbom` gets the
  same file it got before. The stderr line now names the format it wrote.
- A format this tool does not write is exit 2 and writes no file: a CycloneDX document in
  a file named `.spdx.json` would be worse than no file.
- `test/spdx.js` covers the document's required top-level fields, the uniqueness of the
  ids, the relationships, the default format, that both documents describe the same purls,
  and the refusal.
- Trimmed the blank line at the end of `src/policy.js` that the 9.4.0 patch warned about.

## 9.4.0 - 2026-12-30

A policy change you can read before it lands.

### Added

- `slopcheck policy diff a.json b.json` reads two policy files the way a scan reads them
  and lists what moved: a rule made stricter or looser, a rule setting added or removed, a
  name newly ignored or no longer ignored, and a setting that changed. `--json` is the same
  reading as data, with a count of each kind of move.
- A list is compared entry by entry, so a reader sees which name was silenced rather than
  the whole array twice.
- Both files are validated before anything is compared: a policy the tool cannot read is
  exit 2, not a diff against a guess.

### Changed

- `test/policy-diff.js` covers every kind of move, the same policy against itself, a
  missing file and an unknown rule, and one file given instead of two.

## 9.3.0 - 2026-12-30

Throttled is not clean.

### Added

- A registry that answers 429 or 503 is asked again, twice, after the wait it asked for
  in `Retry-After` (capped at ten seconds per wait). The retry decides the verdict: if it
  answers, the scan uses that answer.
- When the retries are spent the name is reported as throttled and the scan exits 2. The
  reason names the registry, the status and the number of retries:
  `npm throttled the scan (HTTP 429) after 2 retries, so nothing was checked`.
- The retry budget now does what it was written to do. It was incremented and then both
  branches of the old code returned the same refusal, so a run that a registry was
  throttling kept waiting on every name; once the budget is spent the remaining names are
  asked once and refused once.

### Changed

- A refusal is never cached, and a throttle is not written to the cache: the next run asks
  again, because "not now" says nothing about the name.
- 503 is treated as the same kind of answer as 429: the registry is asking the scan to come
  back, not telling it the name does not exist.
- `test/throttle.js` stands a registry up in the test process and covers the retry that
  decides the verdict, the exhausted retries and their count in the reason, a real
  `Retry-After` wait, a 503, and that nothing is cached.

## 9.2.0 - 2026-12-30

Look-alike names.

### Added

- A `look-alike` rule: a name spelled in another alphabet that reads as a popular package.
  The skeleton folds NFKC (so fullwidth letters fold too) and maps Cyrillic, Greek and
  non-ASCII Latin letters to the ASCII they render as; the rule fires only when the result
  is a name on the ecosystem's popular list.
- It fires only when the name is not a package with an audience of its own. Above 1,000
  weekly downloads the name is a package, not a typo, and the rule leaves it alone: this is
  the line the rule must never cross, and `test/look-alike.js` holds it.
- Below that, a name that exists blocks with its download count in the reason, a missing
  name blocks with "no package by this name exists", and a name nobody could check stays
  exit 2 with the alphabet as the reason rather than "offline".

### Changed

- The rule replaces `near-name`, `near-name-two-edits` and `not-on-registry` on a
  look-alike. Edit distance counts a foreign letter as one character and calls the same
  name a typo; the alphabet is the accurate explanation, and it is the one a person reads.
- A pure ASCII name is untouched by the rule: the edit-distance rules still own it.
- `data/rules.json` and the table in `docs/RULES.md` are regenerated from the rules (14
  now), with a worked example for the new one.
- Trimmed the blank line at the end of `src/report.js` that made the 9.1.0 patch carry a
  whitespace warning.

## 9.1.0 - 2026-12-30

Findings on the line.

### Added

- `check --format vscode` prints one line per place a finding appears, in the shape every
  compiler has printed since forever: `path:line:col: severity: message (rule)`. An editor
  squiggles the line the name is on and a CI log links to it, instead of a table a machine
  has to parse back into positions.
- Severity follows the verdict: a blocked name is `error`, a warning is `warning`, and a
  name nobody could check is `information` with the exit code still saying 2. A format that
  called everything an error would teach a reader to ignore it.
- `--format text` is the default table, byte for byte, so a script that passes it
  explicitly behaves as before.

### Changed

- An unknown `--format` is exit 2 rather than the default table wearing a new name, and
  asking for `--format vscode` together with `--json`, `--summary`, `--sarif`, `--junit`,
  `--html` or `--github-summary` is exit 2: one output at a time.
- A clean scan under `--format vscode` writes nothing to stdout. A "0 findings" banner would
  arrive in an editor as a diagnostic with a nonsense path.
- `test/format-vscode.js` covers the line count against the JSON occurrences, the line
  number, the three severities, the empty clean output, both refusals, and that
  `--format text` is the default table.

## 9.0.0 - 2026-12-30

The run record, and schema 9.

### Added

- Every `check --json` report carries `run`: an `id` of 16 hex characters, `at`, `root` and
  `version`. The id is derived from the findings (ecosystem, name, verdict, rule, baseline
  acceptance, sorted, hashed), not from the clock or the path, so two scans of the same tree
  agree on any machine and a changed finding changes the id. An id that survived a change
  would look like nothing changed, which is worse than having none.
- `report --merge` carries its own `run` over the merged findings, and an `upgraded` list
  naming any input document it had to fill a run record into.
- A history record written by a scan carries `runId`, and `history --json` and the history
  page carry it through, so a page can name the run that added a name.
- `src/run.js` owns the id and the reader: `findingsId`, `record`, `upgrade`.

### Changed

- `schemaVersion` is 9. Every schema in `schema/` pins it, `check --json` and `merge --json`
  require `run`, and `docs/CONTRACT.md` has a "Schema 9" section that says exactly what a
  reader gains, what a 9 reader accepts, and what an 8.x reader sees.
- `report --merge` accepts documents written by schema 3 through 9. A 6, 7 or 8 document has
  no run record, so the reader derives one from that document's own packages with the same
  function and names the file in `upgraded`; a schema this reader does not know is exit 2
  with the range it does know, rather than a guess.
- `test/run-record.js` covers the id's determinism and its sensitivity to a changed verdict
  and acceptance, the merged run id, the 8-document upgrade and the refusal, and the run id
  in the history record and reading.

## 8.9.0 - 2026-12-30

The history page.

### Added

- `slopcheck history [--history <file>] [--html <file>] [--json]` reads the record the
  scans appended to and writes a page from it: every run with its counts and the change
  since the run above, a bar per run, and the names that appeared or went away between
  one run and the next. No scripts, no external assets, one file.
- `history --json` gives the same reading as data, pinned by
  `schema/history.schema.json`.
- `src/history.js` gains `transitions()`, which works out what one run added and what it
  settled from the names each entry recorded.

### Changed

- An entry that recorded no names says "no names recorded for this run" instead of
  reporting that nothing changed. The difference between "no new names" and "nobody
  wrote the names down" is the point of keeping a record.
- A run that changed nothing is one line on the page, not a card with two empty rows.
- An empty history is exit 2 with the path in the message, and no page is written: an
  empty page would read as "nothing has ever gone wrong".
- `test/history-page.js` covers the refusal on an empty and a broken history, the page's
  escaping of a package name that looks like markup, the no-recorded-names case, the
  schema, the same rows as `--trend`, and that the same history renders the same page.

## 8.8.0 - 2026-12-30

A policy file drafted from the repository.

### Added

- `slopcheck policy init [path]` writes a `slopcheck.policy.json` from what the tree
  actually is: the ecosystems it found, the scopes the project publishes (root
  `package.json` name plus every workspace package name), `failOn`, `failOnUnknown` and
  an empty `ignore` list. Manifests only: no registry, no cache, no scan.
- `--out <file>` writes it somewhere else, `--force` overwrites, and `--json` reports
  what was detected, what was skipped and why.
- The drafted file is parsed and validated against `schema/policy.schema.json` before it
  is written, so a policy the tool hands back always lints clean, and
  `schema/policy-init.schema.json` pins the JSON output.

### Changed

- A key the repository's own `.slopcheckrc.json` already sets is left out of the drafted
  policy and named in the file's header. A policy file wins over that config, so copying
  the key in would have silently replaced a decision the repository made for itself.
- `test/policy-init.js` covers the monorepo draft, the refusal to overwrite, `--force`,
  `--out`, the skipped-key rule, an empty directory, and a scan running under the file it
  drafted.

## 8.7.0 - 2026-12-30

The performance envelope, measured.

### Added

- `slopcheck benchmark` now measures a synthetic tree of 10,000 names as well as the
  popular list and the repository itself, so the number a person reads is the one that
  matters at scale.
- `docs/PERFORMANCE.md` records the 8.7.0 envelope with its method: 2,000 names in 100 ms
  (median, 100-108 ms, 74 MB) and 10,000 names in 630 ms (median, 628-633 ms, 117 MB), both
  offline with a cold cache and `--max-lock 0`, both exit 2 because generated names are
  names nobody could check.
- `test/perf-guard.js` scans 2,000 names and fails past a 6-second ceiling, about sixty
  times the measurement: it catches a change in the shape of the work (an accidental
  quadratic loop, a file read per name), not a slow afternoon.

### Said out loud

- The large case measures the reader, the deduplication and the report path, not the
  registry. A live scan of 10,000 names costs whatever the registry costs, which is what
  `--jobs`, `--timeout` and the windowed scan are for.
- The default `--max-lock 400` caps how many lockfile names are checked. The first version
  of this measurement did not lift it, so the "10,000 names" case was really scanning 400;
  the recorded numbers and the guard both pass `--max-lock 0` now, and the cap is named in
  the document.

### Tests

- New `test/perf-guard.js`. All ninety-two test files green.

## 8.6.0 - 2026-12-30

As a module.

### Added

- `require('slopcheck')` (package `main` is now `src/index.js`) exports `scan`, `check`
  (the same function), `extract`, `catalogue`, `RULES`, `VERSION` and `API_VERSION`.
- `scan(root, options)` returns one object - `{ root, results, summary, filesScanned,
  ignored, skipped, cfg, exitCode }` - and prints nothing, never touches
  `process.exitCode`, and takes the flags by their own names.
- `API_VERSION` moves when the exported shape changes and not before, so a caller can pin
  the surface it depends on.
- `test/module-api.js` pins the exported names, their types, the returned object's keys,
  every finding's keys, that a programmatic scan prints nothing, and that `process.exitCode`
  is left alone.

### Tests

- New `test/module-api.js`. All ninety-one test files green.

## 8.5.0 - 2026-12-30

The rule catalogue as data.

### Added

- `data/rules.json`: every rule with its sentence, the severity it carries unless a
  policy says otherwise, and the ecosystems it can fire in. It is generated from
  `src/rules.js` by `scripts/rule-catalogue.js`, so a policy is written against the same
  list the scanner judges with.
- `check --rules-json` prints the catalogue and returns: no scan, no network, no project
  needed.
- `schema/rules.schema.json` describes the catalogue, and the suite validates the shipped
  file against it.

### Tests

- New `test/rule-catalogue.js`: every rule has a sentence and metadata, a rule with no
  metadata is an error rather than a silent gap, the shipped `data/rules.json` is exactly
  what the generator writes now (so it cannot go stale), and `--rules-json` prints the
  same list with `security-holding` still npm's alone. All ninety test files green.

## 8.4.0 - 2026-12-30

A scheduled run.

### Added

- `slopcheck monitor [path]`: scans, records the run in the history, and exits 0 when the
  only findings are the ones already recorded, 1 when a finding was not there last time,
  and 2 when something could not be checked.
- The history entry now carries the names of the findings (bounded at 500, with a
  `findingsTruncated` flag), so "new" is a set difference rather than a count that
  happens to match.
- The first run records what it finds and passes: a scheduled job does not fail on its
  first night for findings it inherited.
- `--quiet` prints nothing when there is nothing new, which is what a cron job wants; the
  exit code carries the answer.
- The inner scan's own "since the last run" sentence is suppressed under `monitor`, so a
  scheduler gets one block rather than two reports.

### Tests

- New `test/monitor.js`: the first run recording and passing, the second quiet, a new
  finding failing the run and naming only the new one, `--quiet` silent, an unchecked
  name giving exit 2, and a broken history stopping the run before it scans. All
  eighty-nine test files green.

## 8.3.0 - 2026-12-30

Two scans, side by side.

### Added

- `slopcheck scan-diff a.json b.json` compares two reports and lists what appeared, what
  went away, and what changed its verdict or reason, with both reasons printed for a
  change. A name that was clean and is still clean is in none of the lists.
- `--json` emits `schema/scan-diff.schema.json`. The command is a review, not a gate:
  exit 0 with a diff, exit 2 when a file cannot be read or is not a report.

### Tests

- New `test/scan-diff.js`: appeared, went away and moved as three lists with their
  reasons, a clean name in none of them, the text report's NEW/GONE/MOVE lines and its
  counts, no change stated as no change, and a missing file, a non-report and a single
  argument each refused with exit 2. All eighty-eight test files green.

## 8.2.0 - 2026-12-30

The history read back.

### Added

- `--trend [n]` prints the last n recorded runs (default 10) as a table: the date, the
  four counts, and beside each count the change since the run above, so a person reads
  down the column and sees whether the tree is getting better.
- `--trend --json` carries the same rows as data, each with its counts and its change.
- With no `--history` path it reads `.slopcheck-history.jsonl` in the scanned folder, and
  with no recorded runs it says so and exits 2 rather than printing an empty table.
- `--trend` reads the history and returns: it needs nothing to scan, so it works in a
  folder that is not a project.

### Tests

- New `test/trend.js`: the rows (the last n, oldest first, each with its change), the
  table's header and its sign marks, the JSON, and the refusal with a sentence when
  there is no history. All eighty-seven test files green.

## 8.1.0 - 2026-12-30

A history of runs.

### Added

- `--history <file>`: each run appends one JSON line with the date, the version, the
  root and the four counts, and prints what changed since the last entry
  (`3 blocked (+1), 0 warned (-2) since the last recorded run`). `check --json` carries
  the entry, the previous entry, the delta and that sentence.
- A history file that cannot be read, or that has a line which is not a history entry,
  stops the run with exit 2 rather than being quietly replaced: a history nobody can
  read is not a history.
- A history file that cannot be written is exit 2 as well, after the scan, so a run
  never claims to have recorded something it did not.

### Fixed

- 8.0.0 shipped with `package.json` still saying 7.9.0, so `slopcheck --version` and the
  release name disagreed. The version is 8.1.0 here, and a new
  `test/version-consistency.js` pins `--version`, `package.json`, the newest changelog
  entry, the version in `check --json` and the schema number together, so the next
  release cannot drift the same way. The 8.0.0 zip should be treated as superseded.

### Tests

- New `test/history.js` and `test/version-consistency.js`. All eighty-six test files
  green.

## 8.0.0 - 2026-12-30

The contract again.

### Added

- Schema 8: `registries` (the endpoints and feeds in force, and where a credential came
  from, never the credential), `sbom` (the inventory this run wrote) and `fix` (the
  ecosystems a name fix and a range fix actually cover) are in the contract.
- `docs/CONTRACT.md` states what schema 8 adds, the promise for 8.x, and what a 7.x
  reader does with an 8.x document.
- Every JSON document the tool writes now says `schemaVersion: 8`.

### Changed

- Nothing is removed and no verdict changes. The new keys are additions.

### Tests

- Every suite that pins the schema number now pins 8, and the check schema carries the
  new objects with `additionalProperties: false`, so an unplanned key in `registries`,
  `sbom` or `fix` fails the suite. All eighty-four test files green.

## 7.9.0 - 2026-12-30

The policy file grows feeds.

### Added

- A config or policy file can name its registries: `feeds.registry` (per ecosystem),
  `feeds.scopes` (an npm scope) and `feeds.names` (`ecosystem:name`). A repository
  needs no flags at all, and a flag still beats the file for the same selector, because
  the flag is the narrower statement about this run.
- `schema/policy.schema.json` is the published schema for a policy file, and
  `slopcheck policy lint --policy-file <file>` validates against it, so "it parses" is
  not the only claim the linter makes.
- A feed that is not an http(s) URL, an unknown ecosystem, a scope that is not a scope
  and a name that is not `ecosystem:name` are all refused with exit 2 before anything is
  asked.

### Tests

- New `test/policy-feeds.js`: the schema accepting a real policy and refusing a bad
  `failOn` and an unknown key; a policy's registry and scope feeds answering a scan with
  no flags; a flag beating the file; a broken feed refused by `policy lint`; and the
  linter saying "valid against schema/policy.schema.json" rather than only "it parses".
  All eighty-four suites green.

## 7.8.0 - 2026-12-30

`--fix` in a Gemfile, a gemspec and a composer.json.

### Added

- A blocked gem in a `Gemfile` (plain or inside a `group` block), a dependency in a
  `.gemspec`, and a `composer.json` entry in `require` or `require-dev` are repaired in
  place, with the version requirement left exactly as it was.
- A lock file is never rewritten by a name fix. `Gemfile.lock`, `composer.lock`,
  `package-lock.json` and the rest are generated, so the plan names how many lock
  occurrences it left for the next install instead of editing them.
- The dry run still writes nothing at all, including the lock files it skipped.

### Tests

- New `test/fix-ruby-php.js`: a Gemfile with a plain gem and one in a group, a gemspec
  dependency, and a composer.json with a name in `require` and one in `require-dev`;
  the lock files byte-identical before and after, and the skipped count printed. All
  eighty-three suites green.

## 7.7.0 - 2026-12-30

`--fix` in a JVM pom and a .NET project.

### Added

- A blocked Maven coordinate is repaired inside its own `<dependency>` block: the
  groupId and artifactId are rewritten together, and a same-named artifact under
  another group is left alone. The dry run shows the line that changes and its
  replacement.
- A blocked NuGet id is repaired in its `Include="..."` attribute, in a project file or
  a `packages.config`, with the version left exactly as it was.
- Every other ecosystem keeps the name fix it had. A range finding is still repaired
  only by the range path, and a name with no suggestion is still left alone.

### Tests

- New `test/fix-jvm-dotnet.js`: a dry run that writes nothing and shows the right line,
  an applied Maven fix that repairs one block and not the same artifact under another
  group, a NuGet id repaired with its version untouched, and a name with no suggestion
  left alone. All eighty-two suites green.

## 7.6.0 - 2026-12-30

The bill of materials.

### Added

- `--sbom <file>` writes a CycloneDX 1.5 inventory from the same scan: `bomFormat`,
  `specVersion`, a random `serialNumber`, `version: 1`, metadata with the tool and the
  root, and one component per package the scan saw.
- Each component carries its purl per ecosystem (`pkg:npm/%40acme/ui@1.0.0`,
  `pkg:maven/org.springframework/spring-core@6.1.0`, `pkg:composer/vendor/name@v`,
  `pkg:gem/name@v`, `pkg:golang/module@v`, `pkg:nuget/Name@v`), its version when a
  manifest states one, and properties for the ecosystem, the verdict and the file and
  line that declared it.
- A blocked name is in the inventory, marked with its verdict: a bill of materials is
  not a verdict.
- An SBOM that cannot be written is exit 2, not a scan that pretends it wrote one.

### Said out loud

- The document is checked against the shape CycloneDX 1.5 requires at the top level and
  per component. The full official JSON Schema is not run against it, because that
  needs a JSON-Schema engine this tool does not ship.

### Tests

- New `test/sbom.js`: the purl for each of the eight ecosystems, the document's required
  fields, one component per package against the same scan's JSON, the declaring file and
  verdict properties, a blocked name present, an unwritable path refused with exit 2, and
  an empty scan producing an empty inventory. All eighty-one suites green.

## 7.5.0 - 2026-12-30

`doctor` checks the feeds.

### Added

- Every configured mirror and feed is a check of its own in `slopcheck doctor`: the
  feed is asked for a name it should know, and the line says which feed and what came
  back. A feed that answers passes (a 404 for the probe name still proves it is up).
- A feed that wants a token is a warning that names the environment variable to set,
  not a broken install.
- A feed that cannot be reached is a fail, because a scan against it would report every
  name as unchecked, and the install's sentence says it is broken.
- `doctor` reads the same registry settings a scan does, from one helper, so the two
  cannot disagree about what a valid mirror or feed is.

### Tests

- New `test/doctor-feeds.js`: a feed that answers, one that answers 401, one that hangs
  up, a scope feed, and no feed configured at all; the token never appears in the
  report or on the error stream. All eighty suites green.

## 7.4.0 - 2026-12-30

A feed that refuses.

### Added

- A refusal names the endpoint that refused and the status it gave: `npm refused
  (HTTP 401) at https://npm.internal/`, or `npm refused (no answer)` when the feed
  never replied. Every ecosystem says it the same way, from one helper.
- `evidence.endpoint` carries the feed that answered or refused, and is `null` when the
  public registry did. A report can now say which registry a finding came from.
- The name stays `unknown` and the run is exit 2, so a private feed nobody can reach is
  never a clean scan.

### Tests

- New `test/refused-feed.js`: a feed answering 401, one answering 403 and one hanging up
  the connection, each giving exit 2, an `unknown` name, a reason naming the registry,
  the status and the feed, and `evidence.endpoint` set; the JSON on the shipped schema;
  and a public-registry scan leaving `endpoint` null. All seventy-nine suites green.

## 7.3.0 - 2026-12-30

Credentials for a private feed.

### Added

- `--registry-token-file <file>`: one JSON object of ecosystem to token, and
  `SLOPCHECK_<ECOSYSTEM>_TOKEN` in the environment. Both are read at start, held in
  memory and turned into a header at request time.
- Each ecosystem gets the header it wants: npm a bearer header, NuGet its API key
  header, PyPI basic auth with `__token__` when the token carries no user, and basic or
  bearer for the rest.
- A token is only sent to a private endpoint (a mirror or a feed). A token meant for an
  internal mirror is never sent to a public registry.
- The token is never written to the config, the cache, a report, a SARIF file, the
  audit page or a log line.
- A token file that cannot be read, is not one JSON object, or names an ecosystem this
  does not read, is exit 2 before anything is asked.

### Tests

- New `test/credentials.js`: a private registry that answers only with the bearer
  header, so the header is observed rather than assumed. Without a token the feed
  refuses and the name is `unknown` (exit 2, never clean); with the token from the
  environment and from a file the name is checked; the token appears in neither stdout,
  stderr nor the cache; a missing, malformed or misnamed token file is exit 2; and the
  header table is checked per ecosystem, including that a public endpoint gets no
  header at all. All seventy-eight suites green.

## 7.2.0 - 2026-12-30

Feeds by scope and by name.

### Added

- `--feed @scope=<url>` sends an npm scope to its own registry, and `--feed
  ecosystem:name=<url>` sends one package in one ecosystem to its own. Everything else
  still goes to the public registry or the mirror, so a private scope does not blind
  the scan to the rest of the tree.
- The registry lookup is chosen per name, so the packument and the version document for
  a fed name both come from that name's feed.
- Answers are cached under the endpoint that gave them, so a feed never answers for the
  public registry, or for another feed.
- A selector that is not a scope or an `ecosystem:name` pair, and a URL that is not
  http(s), are refused with exit 2 before any request.

### Fixed

- `Registries` had two `npmVersion` methods: the provenance one added in 6.5.0 had
  silently replaced the pin-check one, which left the first as dead code. Pin checks
  worked, because the surviving method returns the version too, but the file said one
  thing and did another. There is one method now, and it honours a feed.

### Tests

- New `test/feeds.js`: two stand-in registries that answer for different names, so
  which one answered is visible. The public name comes from the public registry, the
  scoped name and the named package come from their feed, a scope with no feed is still
  asked of the public registry, each feed's answers are cached under its own endpoint,
  and a bad selector is refused with exit 2. All seventy-seven suites green.

## 7.1.0 - 2026-12-30

Your own registry.

### Added

- `--registry <ecosystem>=<url>` points any of the eight registry endpoints at a
  mirror or an internal feed, and it repeats, so one run can use an internal npm
  mirror, an internal PyPI and the public crates.io at once.
- Every endpoint the tool reads now lives in one table (`DEFAULT_ENDPOINTS`), so a
  mirror is a setting rather than a second code path: the same reader, the same rules,
  the same verdicts. Moving an ecosystem moves every endpoint it needs (npm's download
  count is not asked of a mirror that does not serve it).
- Answers are cached under the mirror they came from, so a mirror's answer is never
  read back as the public registry's, or the other way round.
- A setting that names an ecosystem this does not read, or a URL that is not http(s),
  is refused with exit 2 before any request.
- `--registry npm|pypi` still selects the ecosystem for `explain`, unchanged.

### Tests

- New `test/registry-mirror.js`: a stand-in registry on 127.0.0.1 answering for two
  names, one of which does not exist publicly; the scan taking the mirror's answers
  (express, which exists publicly, blocks because the mirror does not have it); the
  mirror asked for the pinned version too; the answers cached under the mirror; the
  same cache offline not pretending the mirror answered for the public registry; and
  a bad ecosystem and a bad URL refused with exit 2. All seventy-six suites green.

## 7.0.0 - 2026-12-30

The contract again.

### Added

- Schema 7: the eight ecosystems (`maven` and `nuget` join the six), provenance
  (`evidence.provenance`, `summary.provenance`), the maintainer record
  (`evidence.maintainers`, `summary.maintainerChanges`), the policy in force
  (`policyFile`) and the lock comparison (`schema/diff-lock.schema.json`) are all in
  the contract, and `docs/CONTRACT.md` states what schema 7 adds, the promise for 7.x
  and what a 6.x reader does with a 7.x document.
- Every JSON document the tool writes now says `schemaVersion: 7`: check, explain,
  audit, fix, merge, diff-lock, doctor, policy lint, cache and benchmark.
- The corpus now covers eight ecosystems: an npm app, a Django app, a Rust CLI and a
  Go service join Rails, Laravel, Symfony, Spring PetClinic and the ASP.NET Core API.

### Fixed

- A name nobody could check was claimed to belong to another ecosystem: `redis` in a
  requirements file came back as "not on PyPI, but it is an npm package" during an
  offline corpus run, because the wrong-ecosystem rule fired on an unchecked name as
  well as on a registry's "not here". It now fires only on a real not-found answer.
  The new corpus projects found this; no unit test had.

### Changed

- Nothing is removed and no verdict changes. The new keys are additions, and a reader
  that ignores keys it does not know needs no change at all.

### Tests

- Every suite that pins the schema number now pins 7, the wrong-ecosystem suite covers
  a not-found answer from the cache rather than an unchecked name, and the corpus
  test covers the four new projects. All seventy-five test files green.

## 6.9.0 - 2026-12-30

The merged report gets a page.

### Added

- `slopcheck report --merge a.json b.json --html merged.html` writes the merged
  answer as one self-contained page: every source with its package count, the four
  counts, and every finding with its reason and the file and line it came from. A
  name found in two roots is one row, as in the text report.
- One file, no assets, no scripts, no network, like the single-scan page, so it can
  be attached to an issue or opened from a download folder.
- A merge with nothing to report says so on the page instead of writing an empty
  table.

### Tests

- New `test/report-html.js`: two roots becoming one page with both verdicts, the
  file and line, the source list, no `<script>`, no `<link>`, no URL; and a clean
  merge saying so. All seventy-eight test files green.

## 6.8.0 - 2026-12-30

One policy, many repositories.

### Added

- `--policy-file <path>` reads a shared policy: the same shape as `.slopcheckrc.json`,
  validated the same way, winning over the repository's own file for every key it
  sets. A repository still supplies whatever the policy leaves out, and flags still
  beat both.
- A config can name its policy with `"policyFile": "..."`, resolved relative to the
  config file, so a repository needs no flag in its CI.
- A policy file cannot point at another policy file, so what is in force is always one
  file you can read.
- `slopcheck policy lint --policy-file <file>` reads a shared policy on its own,
  before any repository uses it.
- `check --json` reports `policyFile`, the shared policy that was read or `null`.

### Tests

- New `test/policy-file.js`: the policy applying and being named in the JSON, the
  same policy inline giving the same scan (the block's proof, asserted field by field),
  a config naming its policy, a bad policy refused with exit 2 before anything is
  scanned, a policy chain refused, and `policy lint` on a shared file. All
  seventy-seven suites green.

## 6.7.0 - 2026-12-30

What a lock bump changed.

### Added

- `slopcheck diff-lock a.lock b.lock` reads two locks and reports the names added,
  the names removed and the versions that moved. A move is flagged when the major
  changed, when a `0.x` minor changed, or when the version went backwards; the rest
  are listed without a flag.
- Every lock format the scanner reads is read here: npm's lock (v1 and v2/v3), yarn,
  pnpm, Cargo, poetry, composer, `Gemfile.lock` and NuGet's `packages.lock.json`. The
  format is recognised from the content as well as the file name, so a copy under
  another name still reads as the lock it is.
- `--json` emits `schema/diff-lock.schema.json`. It is a review, not a gate: exit 0
  with changes, exit 2 when a side cannot be read, and never an empty diff in place
  of a refusal.

### Tests

- New `test/diff-lock.js`: what counts as a jump, an npm bump end to end with the
  JSON on its schema, every supported format read, no change stated as no change, and
  an unreadable lock refused with exit 2. All seventy-six suites green.

## 6.6.0 - 2026-12-30

Who can publish it.

### Added

- A package whose maintainers are not the maintainers recorded in the snapshot this
  tool ships is a warning under the new `maintainer-changed` rule, with the added and
  removed handles as evidence and a count in `summary.maintainerChanges`. The record
  is the answer shipped with the tool, so the comparison costs no request, and an
  offline scan compares the snapshot with itself and reports nothing.
- A name the snapshot does not cover has no record to compare, so it is left alone:
  no record is not the same as no change.
- The change gates a build under `--fail-on warn`, and `slopcheck ignore add` already
  silences a name whose maintainers are expected to move.

### Tests

- New `test/maintainers.js`: the comparison (added, removed, reordered, nothing
  recorded), a changed set warning with the handles named, the same set staying
  quiet, a name with no record staying quiet, the schema, and the gate. All
  seventy-five suites green.

## 6.5.0 - 2026-12-30

Provenance.

### Added

- `--provenance` reports, per package, whether the release publishes an attestation:
  `attested` (with the predicate it proves), `none`, `not-checked`, or `not-supported`
  for an ecosystem with no attestation mechanism. It is evidence only: no verdict
  changes, and every answer is counted in `summary.provenance`.
- `--require-provenance` turns an npm release with no attestation into a warning under
  the new `unattested-release` rule, and a release that could not be asked about into
  `unknown`. An unchecked release never reads as proven.
- The answer comes from npm's own registry, which serves the attestation for the
  version, so it is evidence rather than a claim the package makes about itself.

### Said out loud

- Only npm publishes attestations that this reads. PyPI's PEP 740 attestations are
  not exposed on the JSON API for the releases checked here, so they are not read
  and PyPI reports `not-supported` rather than a guess.

### Tests

- New `test/provenance.js`: an attested release, an unattested one, a release nobody
  could ask about, an ecosystem with no mechanism, the schema, and the gate under
  `--fail-on warn`. All seventy-four suites green.

## 6.4.0 - 2026-12-30

The rules the three new ecosystems need, and the corpus grown to cover them.

### Added

- `packages.lock.json` is read: the whole resolved graph, direct and transitive, so
  a typo in a package the project never names itself is still a finding. A `Project`
  entry is a local project reference and not a package. The resolved version is not
  claimed as a pin, because it came from the registry by definition.
- A pinned Maven or NuGet version is checked against the registry's version list, and
  a version the registry does not publish is a block: the name is real and the install
  still cannot resolve. This includes a pinned name that is on the popular list: for
  those two ecosystems the version is the question, so one request is made for it.
  npm keeps its no-request path, because its latest versions are recorded offline.
- The corpus grows from three real projects to five: Spring PetClinic (Maven) and an
  ASP.NET Core API (NuGet) join Rails, Laravel and Symfony, so the false-positive
  check now covers eight ecosystems.

### Not done, and said out loud

- A pinned version of a name that is on the popular list is still not version-checked
  in the ecosystems whose recorded data carries no version list: `npm`, `pypi`,
  `cargo`, `rubygems`, `packagist`. Those pins are reported as unchecked, never as
  passing.
- Transitive NuGet entries are name-checked only. A lock's resolved version is not a
  pin, so it is not version-checked.

### Tests

- `test/nuget.js` covers the lock file: a transitive typo blocks, a local `Project`
  entry is not a package, and an unpublished pin blocks on its own reason.
- `test/corpus-new-ecosystems.js` scans the two new projects and requires zero
  findings and zero unchecked names. All seventy-three suites green.

## 6.3.0 - 2026-12-30

NuGet.

### Added

- `*.csproj`, `*.fsproj` and `*.vbproj` are read: `PackageReference` with the
  version as an attribute or as a child element, and `PrivateAssets="all"` marked
  dev. A version that is a property (`$(Version)`) is not claimed.
- `packages.config` is read, one package per line.
- `Directory.Packages.props` is read, so central package management is understood:
  a reference with no version in the project file and the same id in the props file
  is one package with both occurrences kept.
- NuGet ids are case-insensitive, so the popular list and the registry are matched
  lowercased. The popular list is 1,000 real package ids with their download counts,
  taken from NuGet's own search API.
- The registry check is the flat container's version index: a 404 is the whole
  finding. The registration and search services are not used, so the check does not
  depend on a second service being up.

### Fixed

- The published schemas listed six ecosystems: `maven` was missing from
  `schema/check.schema.json` and `schema/merge.schema.json` since 6.1.0, so a Maven
  run's JSON did not validate against the schema it shipped. `maven` and `nuget` are
  both in the list now, and the Gradle and NuGet suites validate their JSON against
  the shipped schema, so the next ecosystem cannot drift the same way.
- `wrong-ecosystem` now names Maven Central and NuGet, so a name copied from the
  wrong manifest in either of those ecosystems says where it does belong.

### Tests

- New `test/nuget.js`: both version forms, `PrivateAssets`, a property refused, a
  `packages.config`, the fixture scanning end to end offline with a blocked id and a
  suggestion, central package management merging two occurrences into one package,
  and the JSON validated against the shipped schema. All seventy-two suites green.

## 6.2.0 - 2026-12-30

Gradle.

### Added

- `build.gradle` and `build.gradle.kts` are read: Groovy's quoted form, Groovy's
  map form (`group: 'g', name: 'a', version: 'v'`) and Kotlin's call form. `test*`,
  `kapt`, `ksp` and `annotationProcessor` configurations are marked dev.
- `gradle/libs.versions.toml` version catalogs are read, in both the one-string and
  the `module =` form. A plugin id is not a library and is not read as one.
- A coordinate with a variable in its group or artifact is not guessed at; a
  variable version keeps the name and claims no version.

### Tests

- New `test/gradle.js`: both build-file forms, a local project left alone, a Kotlin
  call form, a variable refused, a catalog with a plugin section, and the fixture
  scanning end to end offline. All seventy-one suites green.

## 6.1.0 - 2026-12-30

Java.

### Added

- `pom.xml` is read: every `<dependency>` block on its own, the `<parent>`
  coordinate, and `dependencyManagement`. A `system` scope dependency is a jar on
  the machine, not an artifact, so it is skipped; `test` and `provided` scopes are
  marked as dev.
- Maven Central as a registry, through the artifact's own `maven-metadata.xml` on
  repo1.maven.org. The search index is deliberately not used: it is a second
  service that can be down while the repository is fine, which is exactly what
  happened while this version was being built.
- The `maven` rules: a missing coordinate blocks and names the coordinate it
  probably meant; one keystroke from a popular coordinate warns; a coordinate in
  the popular list needs no request.
- `data/top-maven.json`, 124 coordinates in common use.

### Tests

- New `test/maven.js`: a pom with a parent, a test scope and a system scope, a
  block with no groupId contributing nothing, the rules, the fixture scanning end
  to end offline, and a coordinate outside the popular list judged on the
  registry's answer. All seventy suites green.

## 6.0.0 - 2026-12-30

The contract again, and this closes the 5.1.0 to 6.0.0 block.

### Changed

- **Schema 6** on every JSON output. `ecosystem` is now one of `npm`, `pypi`,
  `cargo`, `go`, `rubygems`, `packagist`, in `check --json` and in a merged report.
  `docs/CONTRACT.md` states what 6 adds: six ecosystems, the two new rules
  (`too-new`, `wrong-ecosystem`), what a run could not do (`--timeout` produces
  `unknown` with the reason, `summary.failOnUnknown` records what the project
  asked an unchecked name to mean), and the diagnostics' stable shapes.
- **A written compatibility promise for 6.x**: nothing removed within the major,
  additions allowed and readers ignore unknown keys, exit codes keep their meaning,
  a verdict never becomes quieter without the changelog naming the findings it
  changes, a new ecosystem is an addition and never changes which registry checks
  a name, and the replay promise holds.

### Tests

- The contract test now asserts schema 6 for the merged report as well. All
  sixty-nine suites green.

## 5.9.0 - 2026-12-30

A scan that never hangs.

### Added

- `--timeout <seconds>`: a budget for the whole run, not for one request. Once it
  is spent nothing new is asked, and every name it did not reach is reported as
  unchecked - "not reached within the --timeout budget, so nothing was checked" -
  so the run exits 2 instead of passing.
- Answers already in the cache, or in a recorded run being replayed, are still used
  after the budget is spent, because those cost nothing.

### Tests

- New `test/timeout.js`: a spent budget reporting every name unchecked and exiting
  2 within a second, a generous budget changing nothing, cached answers still used
  after the budget, and three impossible budgets refused. All sixty-nine suites
  green.

## 5.8.0 - 2026-12-30

How findings rank in code scanning.

### Added

- Every SARIF rule carries a `security-severity` score, and so does every finding:
  error 8.0, warning 5.0, note 2.0. GitHub ranks code-scanning alerts by it.
- A finding's score follows the level it actually got, so a rule a project raised
  to a block ranks as one and a rule it lowered ranks down.

### Fixed

- The SARIF rule list was a hand-written copy that had drifted: `too-new` and
  `wrong-ecosystem` were missing from the metadata. It is now taken from the rule
  list itself, and a test asserts every rule is there - a rule that vanishes from
  the metadata goes quiet without anyone deciding that.

### Tests

- New `test/sarif-severity.js`: every rule present, every rule rankable, a raised
  rule ranking as a block and a lowered one as a warning, and a finding with no
  policy taking its rule's own level. All sixty-eight suites green.

## 5.7.0 - 2026-12-30

A name copied from the wrong manifest.

### Added

- The `wrong-ecosystem` rule: a name that is not on the registry its manifest asks
  about, but is a package in another ecosystem, is reported as what it is - "not on
  npm, but it is a PyPI package - this manifest mixes ecosystems" - instead of
  reading as a typo. It applies to a block or an unknown verdict only, and never
  replaces a bigger finding like a security-holding name.
- The check costs nothing: the popular lists the tool already ships are the
  evidence, so no extra request is made.

### Tests

- New `test/wrong-ecosystem.js`: the rule in isolation, a PyPI name in an npm
  manifest, an npm name in a requirements file, an unknown name staying unknown,
  and the rule being in the rule list and the generated docs. All sixty-seven
  suites green.

## 5.6.0 - 2026-12-30

The false-positive check, as a command.

### Added

- `slopcheck corpus`: scans the real projects shipped with the tool (a Rails app, a
  Laravel app, a Symfony skeleton) and reports any block or warning as a false
  positive, because every name in them is real. Names it could not judge offline are
  counted apart, and the output says the command proves the reader, not the registry.
  Exit 1 on a finding, 0 otherwise. `--json` for CI.
- It scans offline with whatever cache the caller has, including a cold one: the
  corpus is a check of the reader and must not depend on a warm cache.

### Tests

- New `test/corpus-command.js`: the shipped projects present and found, the command
  reporting no false positive with unchecked names counted apart, a summary with a
  finding failing and naming it, and the command working with a cold cache. All
  sixty-six suites green.

## 5.5.0 - 2026-12-30

Version ranges in the two new ecosystems.

### Added

- Composer ranges are checked: packagist's p2 document already lists every
  version, so `^10.0` is judged against it like any semver range.
- Ruby ranges are checked for the two shapes a Gemfile writes: `~> 7.1.0` becomes
  `>= 7.1.0 < 7.2.0` and `~> 7.1` becomes `>= 7.1 < 8.0`. A prerelease, a wildcard
  or a word is reported as not checked, never guessed at.
- `--fix` repairs a range in each ecosystem's own shape: `~> 99.0` becomes
  `~> 7.2.1` in a Gemfile, `^99.0` becomes `^11.30.0` in a composer.json, and the
  plan is shown before anything is written.
- A rubygems version list is its own request, made only when a Gemfile states a
  range.

### Fixed

- A Gemfile's version requirement was being dropped, so a gem's range was never
  seen. The requirement now travels with the name, and the answer keeps the spec as
  the Gemfile wrote it so a repair can find the text to replace.
- The two new ecosystems' results were built without their range answer, so a range
  finding could not reach the report at all.

### Tests

- New `test/new-ranges.js`: the pessimistic translation and the shapes it refuses,
  both ecosystems judging a range, the repair planned in the right shape and written
  only with `--fix`, and a recorded version list being judged. The corpus test now
  derives a satisfying version list from each manifest's own requirement. All
  sixty-five suites green.

## 5.4.0 - 2026-12-30

The evidence for every finding, in one page.

### Added

- `slopcheck explain --all [path]`: one block per finding with the verdict, the
  rule and what that rule means, the evidence the scan already gathered (registry,
  name state, latest version, downloads, version count, the range), the age and the
  policy when they applied, and every file and line the name appears on.
- `--markdown` gives the same as a table for a pull request; `--json` gives it as
  data. A clean project says there is nothing to explain.
- It scans once and reads what it found: a recorded run explains identically with
  the network off and a cold cache.

### Tests

- New `test/explain-all.js`: the text page, the clean project, the markdown table,
  the JSON, a recorded scan explained with no network, and the collector carrying
  dev, age, accepted and downloads. All sixty-four suites green.

## 5.3.0 - 2026-12-30

The rules the two new ecosystems need.

### Added

- Dev dependencies are marked: npm `devDependencies`, composer `require-dev` and
  `packages-dev`, and a gemspec's `add_development_dependency`. They are checked by
  default, because they run on a developer's machine.
- `--ignore-dev` and `"ignoreDev": true` skip them, and the run counts what it
  skipped: "5 dev dependency(ies) not checked (--ignore-dev)". `--json` carries
  `summary.devSkipped` and each package's `dev`.
- A corpus of three real projects (`fixtures/corpus/rails`, `laravel`, `symfony`),
  read by the suite with recorded answers, proving no false positive on manifests
  nobody wrote to make the tool pass.

### Fixed

- An unset `--ignore-dev` is not the same as `--no-ignore-dev`: the flag now falls
  through to the config when it was not given, and only an explicit
  `--no-ignore-dev` overrides it.

### Not yet

- A gem inside a Gemfile `group` block is not marked as dev, so it is always
  checked. That is the safe direction, and the README says so.

### Tests

- New `test/corpus-new-ecosystems.js`: three real projects with no false positive,
  dev dependencies marked and skipped by count, and the config carrying the choice
  with a bad value refused. All sixty-three suites green.

## 5.2.0 - 2026-12-30

PHP.

### Added

- `composer.json` (`require` and `require-dev`) and `composer.lock` (`packages`
  and `packages-dev`) are read, and the `vendor/package` names are checked against
  packagist.org's p2 endpoint. A `v` prefix on a locked version is dropped.
- The `packagist` rules: a missing package blocks and names the package it probably
  meant; one keystroke from a popular package warns; a name in the popular list is
  clean without a request.
- `data/top-packagist.json`, 134 packages in common use.

### Fixed

- A platform requirement is matched on its whole name: `php` is one,
  `phpunit/phpunit` is a package. A prefix match would have skipped PHPUnit, which
  is exactly the kind of quiet hole this tool exists to avoid.

### Not yet

- Composer version ranges are not checked. The p2 answer carries the versions, so
  the next step is real; until then the run reports the ranges as unchecked rather
  than implying they passed.

### Tests

- New `test/packagist.js`: both manifests, platform requirements skipped, the `v`
  prefix dropped, a manifest that does not parse contributing nothing, the rules,
  the fixture scanning end to end offline, and a package outside the popular list
  judged on the registry's answer. All sixty-two suites green.

## 5.1.0 - 2026-12-30

Ruby.

### Added

- `Gemfile`, `Gemfile.lock` and `*.gemspec` are read: `gem "name"` lines, the
  `GEM` section's specs in a lock file (never `PATH` or `GIT`), and both
  `add_dependency` and `add_development_dependency` in a gemspec. A gem with
  `path:`, `git:`, `github:`, `branch:`, `ref:` or `tag:` is not on rubygems.org
  by design, so it is not checked.
- `rubygems.org` as a registry: one JSON document per gem, carrying the version,
  the download count, the first push and whether it has a project link.
- The `rubygems` rules: a missing gem blocks and names the gem it probably meant; a
  gem one keystroke from a popular one with no audience of its own blocks; a new
  gem with no project links warns.
- `data/top-rubygems.json`, 224 gems in common use, so a well-known gem needs no
  request and a typo has something to be near.

### Tests

- New `test/rubygems.js`: a Gemfile with a path and a git gem left alone, a lock
  file read from its GEM section only, a gemspec's two kinds of dependency, the
  three rule shapes, the fixture scanning end to end offline, and a gem outside
  the popular list judged on the registry's answer. All sixty-one suites green.

## 5.0.0 - 2026-12-30

The contract again, and this closes the 4.1.0 to 5.0.0 block.

### Changed

- **Schema 5** on every JSON output. It adds what the tool knows about a change
  and about a group of scans: `check --json` carries `diff: {ref, added, checked}`
  and `summary.diffSkipped`; `report --merge --json` has its own schema
  (`schema/merge.schema.json`) with `sources`, one summary, and packages carrying
  every root they were found in; and `doctor`, `policy lint`, `cache` and
  `benchmark` are in the contract with their `checks` and `cases`.
- **A written compatibility promise for 5.x** in `docs/CONTRACT.md`: nothing is
  removed within the major, additions are allowed and readers ignore unknown keys,
  the exit codes keep their meaning, a verdict never becomes quieter without the
  changelog saying which findings change, and the replay promise holds.

### Tests

- `test/contract.js` gained the merged report: schema 5, validated against the new
  schema, with every required key present. All sixty suites green.

## 4.9.0 - 2026-12-30

The envelope, measured again wherever it runs.

### Added

- `slopcheck benchmark [--runs n] [--json]`: builds a lockfile of every name in the
  bundled popular list and measures two cases - 625 names offline with a cold
  cache, and the current folder offline with a cold cache - reporting median, min,
  max and peak RSS. `--runs` is 1 to 9; an impossible count is refused.
- The output says what it measured: the scan inside this process, so node starting
  up is not in the numbers, and `docs/PERFORMANCE.md` holds the end-to-end figures
  from a shell.

### Tests

- New `test/benchmark.js`: the generated lockfile being one the scanner reads, a
  timed run with its memory sampled, the table and the JSON agreeing, an
  impossible `--runs` refused, and the median coming from the runs it took. All
  sixty suites green.

## 4.8.0 - 2026-12-30

The cache, on purpose.

### Added

- `slopcheck cache` inspects the cache: entries, pinned entries, how many are past
  the 24h lifetime, the oldest and newest. `--json` for CI.
- `slopcheck cache prune` drops what expired; `slopcheck cache expire <days>`
  drops anything older than that many days. Both write only what they dropped and
  never drop a pinned entry, which is a recorded answer a test depends on.
- A missing cache is fine and says so; an unreadable one, a bad argument and an
  unknown action all exit 2 with the reason.

### Tests

- New `test/cache-command.js`: pinned counted apart and never dropped, inspect as
  text and JSON, prune keeping the pinned entry, expire taking a day count, a
  missing cache and three bad inputs, and a pruned cache not breaking the next
  scan. All fifty-nine suites green.

## 4.7.0 - 2026-12-30

The report says why each line says what it says.

### Added

- The HTML report has three new columns: **Age** (the latest version's age against
  the minimum, marked when it is young), **Policy** (the rule policy that moved
  the verdict), and **Baseline** (`accepted`, or `lapsed <date>` for a baseline
  acceptance that expired). A name with nothing to show gets a dash, not a blank.

### Fixed

- The Where column no longer wraps a path in the middle of a word, and a lapsed
  date wraps inside its own cell instead of running into the file path beside it.

### Tests

- `test/html.js` gained a case for the three columns and their states. All
  fifty-eight suites green.

## 4.6.0 - 2026-12-30

The summary a GitHub job shows.

### Added

- `--github-summary [file]`: appends a markdown job summary to
  `$GITHUB_STEP_SUMMARY` (or the file you name) with the findings table, the
  counts, and what was not checked: unchecked names, private scopes skipped, names
  unchanged since an older lock, names this diff did not add. A second scan in the
  same job appends its own section.
- Asked for with nowhere to write it - no file name and no `$GITHUB_STEP_SUMMARY` -
  the run exits 2 with the reason, instead of showing an empty summary that looks
  clean.

### Tests

- New `test/github-summary.js`: the document's shape and caveats, a named file
  holding two scans in order, the environment variable being used, the nowhere-to-
  write failure, and the summary agreeing with `--json` on the counts. All
  fifty-eight suites green.

## 4.5.0 - 2026-12-30

A hook that looks at the right thing.

### Added

- `slopcheck hook install --pre-push` writes a pre-push hook that scans the whole
  tree, and `hook remove --pre-push` takes it away. Each hook carries its own
  marked block, so installing or removing one leaves the other untouched.
- `--staged`: scans exactly the files staged for commit. The pre-commit hook now
  uses it, so a commit is never failed for a file the person did not touch.
- `--staged` with nothing staged exits 2 with the reason: a scan that read nothing
  is not a pass.

### Changed

- The hook blocks are marked with the hook's name (`slopcheck hook (pre-commit)`),
  so the two hooks cannot mistake each other for themselves. A hook written by an
  earlier version still contains its block, so `hook install` replaces it.

### Tests

- New `test/hooks-targets.js`: both hooks installed and different, removing one
  leaving the other byte for byte, `--staged` reading the index and not the
  working tree, no repository and two narrowing flags both refused, and the
  installed commit hook run for real - blocking a staged fake and passing a clean
  commit. All fifty-seven suites green.

## 4.4.0 - 2026-12-30

A silence is a decision, so it is written as one.

### Added

- `slopcheck ignore add <name> --reason <text> [--until YYYY-MM-DD]` writes the
  entry into the nearest `.slopcheckrc.json`, creating one from the starter if
  there is none. The edit is textual and the result is parsed before it is
  written, so every comment in the file survives and a broken edit cannot land.
- It refuses a silence with no `--reason`, a bad `--until`, a name already
  ignored, and a config that does not parse - each with its own message and with
  nothing written.

### Fixed

- The starter config no longer writes `"failOnUnknown": null`, which 4.2.0's own
  validator rejected: a config from `slopcheck init` was refused by the next run.
  It now shows the key as a comment, and the command that writes an ignore reports
  a config that does not parse instead of throwing.

### Tests

- New `test/ignore-add.js`: a starter config keeping its comments, a config with
  no ignore key and one with entries, three refusals writing nothing, a name
  already ignored, a config that does not parse left alone, a brace inside a
  string not confusing the edit, and the written ignore taking effect on the next
  scan. All fifty-six suites green.

## 4.3.0 - 2026-12-30

Several scans, one verdict.

### Added

- `slopcheck report --merge a.json b.json ...`: reads reports written by
  `check --json` (single-root or multi-root), merges them into one summary and one
  exit code. A name found in two roots is one row naming both, and the worse
  verdict wins. The exit code keeps its meaning: 1 for a block (or a warn with
  `--fail-on warn`), 2 when a name nobody could verify is in the mix.
- `--json` gives the merged document, `schemaVersion: 4`, with `sources` and each
  package's `roots`.

### Fixed

- A file that is not a slopcheck report, a file that cannot be read, and a bare
  `report` with no `--merge` all exit 2 with the reason, rather than merging
  nothing and calling it clean.

### Tests

- New `test/report-merge.js`: two scans merged with the worse deciding, one name
  in two roots as one row, three bad inputs exiting 2, a multi-root report
  flattening with each package keeping its root, and an unchecked name keeping
  the merge at exit 2. All fifty-five suites green.

## 4.2.0 - 2026-12-30

What a name nobody could verify means is the CI's call.

### Added

- `--fail-on-unknown` (a failure, exit 1) and `--no-fail-on-unknown` (reported,
  exit 0), plus `"failOnUnknown": true|false` in the config. The default stays
  exit 2: an incomplete scan is not a clean one. The flag beats the config.
- `--json` carries `summary.failOnUnknown` (`error`, `fail` or `report`), so a
  run records which meaning it was given.
- With `report`, the text report says so: "unchecked names are reported, not
  failed: --no-fail-on-unknown". The name is reported either way.

### Fixed

- A non-boolean `failOnUnknown` in the config is refused with exit 2 instead of
  being read as truthy.

### Tests

- New `test/unknown-policy.js`: the default, both flags and what they print, the
  config carrying the choice with a bad value refused, the flag beating the
  config, and a blocked name still failing under `--no-fail-on-unknown`. All
  fifty-four suites green.

## 4.1.0 - 2026-12-30

A pull request is reviewed for what it added.

### Added

- `--diff [ref]` (default `HEAD`) checks only the names whose occurrence sits on a
  line the diff added, with no lockfile needed. Names that were already there are
  counted: "3 name(s) not added by this diff, not re-checked". A new file counts
  as entirely added. Nothing added is a clean pass that says so.
- `--json` carries `diff: {ref, added, checked}` and `summary.diffSkipped`.
- A diff it cannot compute - not a repository, an unknown ref - exits 2 with the
  reason, rather than scanning everything and calling it a pass.

### Tests

- New `test/diff.js`: an added line checked while the untouched line is counted, a
  new file counting as added, nothing-added reported as a clean pass, no
  repository and an unknown ref both exiting 2, and a private scope staying quiet
  inside a diff. All fifty-three suites green.

## 4.0.0 - 2026-12-30

The contract again, and this closes the 3.1.0 to 4.0.0 block.

### Changed

- **Schema 4** on `check`, `explain`, `audit`, `check --fix`, `doctor` and
  `policy lint`. It adds what the scan knows about a project: the private scopes
  and the age policy (`privateScoped`, `minAgeDays`, `ageJudged`,
  `ageUnchecked`, each package's `age`), decisions with dates
  (`baselineExpired`), and how the run was run (`jobs`, `windows`).
  `docs/CONTRACT.md` states what 4 adds and what it keeps from 3, including the
  replay promise.
- **Four first-class outputs from one scan.** JSON, SARIF 2.1.0, JUnit XML and
  HTML are produced from the same findings. On a multi-root run SARIF now gets
  one run per root and JUnit one suite per root, so each root's findings stay
  attached to that root.
- **A measured performance envelope**, `docs/PERFORMANCE.md`: the numbers, the
  method that produced them, and the limits - including that a million-name tree
  has not been measured and no number is claimed for it.

### Tests

- New `test/formats.js`: JSON, SARIF, JUnit and HTML from one scan agreeing on
  the count, one SARIF run and one JUnit suite per root on a two-root scan, and a
  repeated scan reporting the same findings. All fifty-two suites green.

## 3.9.0 - 2026-12-30

The scan holds a window, not a tree.

### Changed

- The scan runs a window of names at a time (at least 200, `jobs` times a hundred)
  instead of holding every answer for every name at once. What accumulates across
  windows is the verdicts, which are small, and the cache, which is written once
  at the end. `--jobs`, `--max-names`, `--record` and `--replay` all behave as
  they did.
- `--json` carries `summary.windows`, so a run says how many windows it took.

### Tests

- New `test/streaming.js`: 500 names scanned in three windows and in one, with
  identical names, verdicts and rules either way; names either side of a window
  boundary reported once each; `--max-names` still refusing a tree it will not
  hold; and a recorded run replaying identically at a different window size with
  zero requests. All fifty-one suites green.

## 3.8.0 - 2026-12-30

The policy, judged before it is trusted.

### Added

- `slopcheck policy lint [path] [--baseline file]`: reads the config, the
  ignores, the rule policy and the baseline, and judges them without scanning a
  file or asking a registry. Reports unknown keys and bad severities, malformed
  baseline entries, names listed twice, and decisions that have lapsed. Exit 0
  reads clean, 1 has something to fix, 2 cannot be read. `--json` for CI.

### Changed

- One baseline reader (`src/policy.js`) now serves both the scan and the linter,
  so the two can never disagree about what a baseline says.

### Tests

- New `test/policy-lint.js`: a clean policy, an expired ignore and an expired
  acceptance both named, a duplicate reported, an unreadable config and a missing
  baseline failing, the shared reader's five shapes, and a folder with a broken
  dependency linting clean because the linter does not scan. All fifty suites
  green.

## 3.7.0 - 2026-12-30

A baseline is a decision, so it can say who and until when.

### Added

- A baseline entry can be an object: `{"name": "npm:lodahs", "reason": "known
  fixture", "until": "2026-12-31"}`, the same shape an ignore has, because it is
  the same kind of decision. A plain string still works.
- An expired acceptance stops applying: the finding comes back with "a baseline
  acceptance for this expired on 2026-12-31" on the line, and the run counts it
  ("1 baseline acceptance(s) expired and no longer apply").
- `--save-baseline` with `--baseline-until <date>` and `--baseline-reason <text>`
  writes those decisions down. Without either flag it still writes a plain list
  of names.
- `--json` carries `summary.baselineExpired` and each package's `baselineExpired`.

### Fixed

- A baseline that cannot be read is refused with exit 2 and the exact reason: a
  malformed entry used to be able to silence nothing while looking like a
  baseline. Five shapes are refused, each with its own message.

### Tests

- New `test/baseline-dates.js`: a future-dated entry accepting, an expired entry
  returning the finding with the date, five malformed baselines refused, saving
  with a reason and date, saving plain, and a bad `--baseline-until` refused. All
  forty-nine suites green.

## 3.6.0 - 2026-12-30

Two knobs for a tree too big for the defaults.

### Added

- `--jobs <n>`: how many registry requests are in flight (default 8, 1 to 64). It
  changes how long a scan takes, never what it finds; a value it cannot honour is
  refused with exit 2 rather than rounded.
- `--max-names <n>`: a ceiling on the names one run holds (default 20000). A tree
  past it is refused with exit 2, the count, and nothing checked. Trimming would
  be a scan that calls a monorepo clean after reading part of it.
- `--json` carries `summary.jobs`, so a run records how it was run.

### Not in this version

- The streaming rewrite of the scan (holding only a window of names at a time)
  is not here. The ceiling makes the failure honest in the meantime. It moves to
  3.9.0, and the generated docs page moves into 4.0.0.

### Tests

- New `test/scale.js`: `--jobs` at 1, 3 and 64 giving the same answer as the
  default, four impossible `--jobs` values refused, a tree past the ceiling
  refused with nothing checked, three impossible `--max-names` values refused,
  and sixty names from one lockfile scanned inside the ceiling. All forty-eight
  suites green.

## 3.5.0 - 2026-12-30

The format most CI already reads.

### Added

- `--junit [file]` writes JUnit XML (default `slopcheck-junit.xml`): one test
  case per finding per file, one suite per root, the reason as the failure
  message, and `file:line` in the case name. `--junit` also works on the
  multi-root paths, where it writes one suite per root.
- A blocked or warned name is a `<failure>` with its verdict as the type; a name
  the registry could not answer is an `<error type="unchecked">`, so unchecked
  never reads as clean in a CI summary.
- Every XML metacharacter is escaped and illegal control characters are dropped,
  so a package name or reason can never make the document unreadable.

### Fixed

- The `testsuites` totals count test cases rather than findings: one finding in
  two files is two cases, and the totals now agree with the cases underneath.

### Tests

- New `test/junit.js`: escaping, a suite per root with a case per finding per
  file, totals that add up, an unchecked name as an error, and the command run
  both with a file name and with the default. All forty-seven suites green.

## 3.4.0 - 2026-12-30

One command that says whether to trust what the tool just told you.

### Added

- `slopcheck doctor`. Nine checks: the version and node, the data files, the age
  of the bundled snapshot, the config it read and whether it parsed, the state
  of the cache, and a live reachability probe for npm, PyPI, crates.io and the Go
  proxy. Then one sentence: current, stale with what is stale and the fix, or
  broken.
- Exit 0 current, 1 stale, 2 broken. `--json` gives the checks as data.
- `--offline` makes the registry probes say "not asked", never "fine".

### Fixed

- The registry's cache lifetime is exported as `TTL_MS` so the doctor reports the
  same number the cache actually uses, rather than a second copy of it.

### Tests

- New `test/doctor.js`: a current install, a snapshot 200 days old, a broken
  snapshot, a bad config, an unreadable cache, the verdict precedence, and the
  command run both ways from the shell. All forty-six suites green.

## 3.3.0 - 2026-12-30

A release published yesterday has had no time to be read.

### Added

- `"minAgeDays"` in `.slopcheckrc.json`, and `--min-age <days>` on the command
  line. A package whose latest version went out more recently warns: "the latest
  version was published 2 day(s) ago, under the 7-day minimum". `"rules":
  {"too-new": "block"}` turns that into a block, and `"off"` turns it off.
- The rule is `too-new`, documented in `docs/RULES.md` with a worked example.
- Every registry answer now carries when its current version went out: npm's
  `time[latest]`, PyPI's upload time for the latest release, crates.io's
  `created_at` for `max_version`. A name's first-publish date is a different
  question, and a ten-year-old package can ship a compromised release today.
- `--json` carries `summary.minAgeDays`, `summary.ageJudged`,
  `summary.ageUnchecked`, and each package's `age`.

### Fixed

- A policy that cannot judge a single name exits 2 with the reason on stderr,
  instead of passing quietly. Names it could not judge are counted out loud.

### Tests

- New `test/age-policy.js`: young warns and old passes, a bigger finding keeps
  its rule, the flag end to end with `--fail-on warn`, the config plus the rule
  policy raising it to a block, no dates at all exiting 2, and a non-integer
  config value and a negative flag both refused. All forty-five suites green.

## 3.2.0 - 2026-12-30

Your own scope is not a typo.

### Added

- `"scopes"` in `.slopcheckrc.json`. Names inside a declared scope are the
  project's own name space: never reported as a typo of someone else's scope,
  never looked up on a registry that has never heard of them, and counted out
  loud ("1 name(s) in your private scopes, not checked"). `@acme` and `@acme/*`
  read the same, case never matters, and only the declared scope goes quiet.
- The starter config from `slopcheck init` carries the key with a comment.
- `--json` carries `summary.privateScoped`.

### Fixed

- A malformed `"scopes"` value is a config error (exit 2), not a quiet pass:
  `"scopes": ["acme"]` and `"scopes": "@acme"` are both refused with the reason.

### Tests

- New `test/private-scopes.js`: the three scope spellings, a private name
  skipped and counted, an undeclared scope still checked, a private scope
  silencing only itself, three malformed configs refused, and the starter key.
  All forty-four suites green.

## 3.1.0 - 2026-12-30

A dependency bump is a review of what changed.

### Added

- `--since-lock <file>` checks only the names the current lock gained over that
  older lock. Everything already there is counted, not re-checked: "2 name(s)
  unchanged since the older lock". When nothing is new it says so.
- Both lock shapes are read for the comparison, v1 trees and v2/v3 `packages`.
  A lock that cannot be read exits 2, because comparing against nothing is not a
  clean run.
- `--json` carries `summary.sinceSkipped`, so a caller can see what was left out.

### Tests

- New `test/since-lock.js`: reading a lock's names, only the new ones checked,
  a new fake blocking while old ones stay quiet, nothing-new reported out loud,
  and an unreadable old lock exiting 2. All forty-three suites green.

## 3.0.0 - 2026-12-30

The evidence travels with the finding.

### Added

- `--record <file>` saves every registry answer a run used. `--replay <file>`
  runs the same scan with the network off and those answers in hand: the same
  verdicts, the same reasons, the same counts, the same exit code. A review
  tomorrow does not depend on what the registry says tomorrow.
- `schemaVersion: 3` on `check`, `explain`, `audit` and `check --fix`, with the
  fix plan, the parents, the suppressions and the expiry evidence all inside the
  contract rather than beside it.
- `docs/CONTRACT.md` describes the replay promise, the exit-code table and what a
  consumer may rely on.

### Changed

- A replay that does not cover a name reports it unchecked and exits 2, exactly
  like a cold offline run. The bundled snapshot still answers what it can: it is
  evidence too.

### Tests

- New `test/replay.js`: a recorded run replayed cold with the same verdicts and
  zero requests, a missing replay file exiting 2, and a replay that does not
  cover a name reporting it unchecked. All forty-two suites green.

## 2.9.0 - 2026-12-30

Every rule can show what it looks like.

### Added

- `slopcheck --explain-rule <id>` prints one rule: its sentence, and a worked
  example with the verdict it gives. An unknown id exits 2 and lists the real
  ones, so a typo does not read as an empty answer.
- `data/examples.json` holds one worked example per rule, next to the rules.
- `npm run docs:rules` regenerates the worked-examples table in `docs/RULES.md`
  from that file, and `test/rule-examples.js` fails if the two drift apart, so a
  rule cannot ship without an example and the docs cannot fall behind the code.

### Tests

- New `test/rule-examples.js`: the examples and the rules are the same set, the
  docs table matches the generated one, and `--explain-rule` answers for every
  rule while refusing an unknown one. All forty-one suites green.

## 2.8.0 - 2026-12-30

The cache grows up, and roots scan together.

### Added

- The cache file carries `version: 1`. A file written before the version existed
  is read as version 0 and migrated on the next save, so an old checkout keeps its
  answers.
- Compaction on every save: an entry nobody has needed for a week is dropped, a
  pinned entry never is, and the file is capped at 5,000 answers so a long-lived
  checkout cannot grow without limit.
- The cache merges on write. Two roots scanned at the same time share one file,
  and the last save can no longer drop what the other learned.

### Changed

- Several roots are scanned at the same time instead of one after another. The
  output, the order of the sections and the exit code are unchanged.

### Tests

- New `test/cache.js`: a version 0 file read and migrated, two caches on one file
  merging instead of overwriting, compaction dropping stale entries while keeping
  pinned ones and respecting the cap, and a two-root run that leaves the file
  valid and does not rewrite it when it learned nothing new. All forty suites
  green.

## 2.7.0 - 2026-12-30

A registry that refuses is a fact, not a crash and not a silence.

### Added

- A 429 or a 5xx comes back as a refusal carrying the HTTP status, not as a bare
  "unknown". The verdict says it: "the registry refused (HTTP 503), so nothing was
  checked", and `--json` reports `evidence.name: "refused"` so a reader can tell
  "we asked and were refused" from "nobody asked".
- A 429 gets one polite retry honouring `Retry-After`, then the refusal is
  reported. A budget of three refusals per run stops a flaky registry from
  stalling a scan.
- The names that did answer are still reported in full. A run with one refusal
  exits 2, because something was not checked, and that is the same rule the rest
  of the tool follows.

### Tests

- New `test/refused.js`: a 503 as a refusal with its status and an unknown
  verdict, a 429 retried exactly once then reported, and a mixed project where one
  name is refused while another is checked, exiting 2. All thirty-nine suites
  green.

## 2.6.0 - 2026-12-30

The fix is a plan before it is a write.

### Added

- `--fix --json` emits the change plan as data: every change with its file, line,
  `kind` (`name` or `version`), the old text, the new text, and the line before
  and after. `summary` counts the changes, the files and what is still blocked.
- `--json` never writes, even with `--fix`. A bot applies the plan; a reviewer
  reads it first. The schema is `schema/fix.schema.json`, so it is part of the
  same contract as `check` and `audit`.

### Tests

- New `test/fix-plan.js`: a plan covering a name fix and a version repair, the
  proof that no file is touched, a clean project's empty plan, and a run where
  applying the plan by hand produces a clean project. All thirty-eight suites
  green.

## 2.5.0 - 2026-12-30

The Action can now say everything the command can.

### Added

- `--config <file>` picks a config explicitly instead of the nearest
  `.slopcheckrc.json`, so a repository can keep its policy where it likes.
- The Action takes `roots` (more folders in one run), `config`, `baseline` and
  `html-file`. Several roots are scanned together: one summary, one exit code,
  the worst of the sections, and every root keeps its own section in the log.
- The `--json-file` the Action reads now carries the same contract as `--json`:
  `schemaVersion`, `evidence`, `parents`, `range`, `policy` and `accepted`, in
  both the single-root and the multi-root shape.

### Fixed

- The pull request summary counted a baseline-accepted name as blocked, so the
  step failed while the terminal said the run passed. The summary now counts what
  the exit code counts: accepted names are reported, not counted.
- The summary read only the single-root JSON, so a multi-root run reported zero
  packages. It reads both shapes now.

### Tests

- `test/action.js` covers the new inputs, a two-root run counted together, and a
  config plus a baseline passed through the Action. All thirty-seven suites green.

## 2.4.0 - 2026-12-30

A lockfile should hold exactly what the tree needs.

### Added

- `slopcheck audit`: every package in the lock that nothing asks for, with its
  lock line and the URL it would be fetched from. Exit 0 when everything is
  reachable from a manifest dependency, 1 when something is not, 2 when there is
  no lockfile to read.
- `--json` for the audit, validated against `schema/audit.schema.json`, so it is
  part of the same contract as `check` and `explain`.

### What this is not

- An orphan is a package no dependency in the tree declares. A dependency
  confusion attack that names a package some dependency *does* declare is not an
  orphan, and this command will not catch it: `check` does, by asking whether the
  name is real.

### Tests

- New `test/audit.js`: an orphan with its line and source, a transitive package
  that is not an orphan, the JSON against its schema, a clean lock exiting 0, and
  a missing lockfile or folder exiting 2 with a reason. All thirty-seven suites
  green.

## 2.3.0 - 2026-12-30

The SARIF a reviewer sees carries what produced the verdict.

### Added

- The SARIF level follows the final verdict, not the rule, so a rule a policy
  lowered to `warn` arrives as a `warning` and one it raised arrives as an
  `error`. The rule's own default level stays in the rule definition.
- `properties.policy` names the policy that changed a verdict, `properties.range`
  the range status, and `properties.via` the top-level dependency that pulled a
  transitive finding in.
- A finding the baseline accepted is emitted with a `suppressions` entry rather
  than dropped: the alert is still visible in code scanning and can be reviewed
  again, which is the point of a baseline.

### Tests

- New `test/sarif-policy.js`: a blocked finding as an error with its location, a
  policy that lowers the level and is recorded, a baseline-accepted finding as a
  suppression, and a transitive alert carrying its parent. All thirty-six suites
  green.

## 2.2.0 - 2026-12-30

A silence is a decision, and a decision can have a date.

### Added

- An entry in `ignore` can be an object: `{ "name": "npm:lodahs", "reason":
  "fixture, not a dependency", "until": "2026-12-31" }`. When the date passes the
  ignore stops applying, the finding comes back, and the reason says whose
  silence lapsed and when: "an ignore for this expired on 2026-12-31: fixture,
  not a dependency".
- The report counts them: "1 ignore(s) expired and no longer apply", and `--json`
  carries `summary.expiredIgnores` and `ignoreExpired` on the finding.
- A bare name in `ignore` still works, so an old config keeps its meaning. A
  malformed entry - a missing name, a bad date, the wrong type - is refused when
  the config loads, exit 2, rather than silently silencing nothing.
- The starter config written by `slopcheck init` shows the shape.

### Tests

- New `test/ignore-expiry.js`: a future ignore silences, an expired one does not
  and says why, a bare name still works, both malformed shapes exit 2, and the
  starter config documents the key. All thirty-five suites green.

## 2.1.0 - 2026-12-30

A finding in a lockfile now says which dependency pulled it in.

### Added

- A transitive finding names the top-level dependency that leads to it, read from
  `package-lock.json`: the terminal prints `via express`, `--json` carries
  `parents`, and the HTML report shows it under the reason. The answer is the
  nearest top-level dependency, found by walking the lock's declared dependencies
  from the root rather than by guessing from the install path.
- Both lock shapes are read: v2/v3 `packages` maps and the v1 nested tree.
- A name that nothing requires, and a project with no lockfile at all, produce no
  parent rather than an invented one. A name that is itself top-level carries an
  empty list.

### Tests

- New `test/parents.js`: a v3 lock, a name two levels deep still pointing at the
  top-level package, an orphan with no parent, a v1 lock, a project with no
  lockfile, and an end-to-end run where the terminal, the JSON and the lock line
  agree. All thirty-four suites green.

## 2.0.0 - 2026-12-30

The contract: what a caller can rely on, written down and tested.

### Added

- `docs/CONTRACT.md`: the exit codes mean one thing each - `0` clean, `1` a
  finding at the `--fail-on` level, `2` something could not be checked or the
  command could not run. `2` is never "clean" and never "broken".
- `--json` on `check` and `explain` carries `schemaVersion: 2`. The schemas are
  `schema/check.schema.json` and `schema/explain.schema.json`, and the test suite
  validates both outputs against them.
- Every package in `check --json` carries `evidence`: the registry, whether the
  name was `found`, `missing`, `bundled` (on the shipped popular list, so no
  request was needed) or `not-checked`, the latest version if one was seen, the
  weekly downloads, the range and its status, and the policy that changed the
  verdict if one did. An `ok` with `evidence.name: "not-checked"` is not a clean
  bill of health, and the exit code agrees.

### Measured

- A tree of every popular name in the shipped list - 505 today - scans cold with
  zero network calls in about 55ms, well inside the five second promise. The
  promise was written as "1,000 names"; 505 is the number of names that can be
  checked with no network at all, so that is the number measured rather than a
  bigger one that would have needed the network to mean anything.

### Tests

- New `test/contract.js`: each exit code case by case, `--fail-on warn` as the
  only thing that makes a warning fail, both JSON outputs validated against their
  schemas, evidence present on every verdict including a missing name, and the
  popular-name tree timed. All thirty-three suites green.

## 1.19.0 - 2026-12-30

The report you hand over carries the evidence, not just the verdict.

### Added

- The HTML report prints the range behind a version verdict under the finding:
  `^20.0.0 -> nothing published`, `^6.0.0 -> 6.0.1`, `tag latest -> 7.1.2`, or
  `not checked`. A finding a rule policy changed is marked `policy: warn` or
  `policy: block`.
- The footer counts the ranges checked, the ranges not checked, and the findings
  the policy turned off, so the numbers in the report match the numbers in the
  terminal and in `--json`.

### Tests

- `test/html.js` grows a case for the evidence: an impossible range shown as
  such, a policy change visible, and the counts in the footer. All thirty-two
  suites green.

## 1.18.0 - 2026-12-30

In Go, a replaced module is never downloaded, so it is not the name to check.

### Added

- `go.mod` `replace` directives are read, single-line and in a block. The module
  being replaced is no longer reported: Go does not fetch it. The replacement is
  reported when it names a module path, because that is what gets downloaded, and
  a replacement that names a folder is the project's own code and is skipped.
- A replacement carrying a version is checked as a pin, so
  `replace github.com/gin-gonic/gin => github.com/gin-gonic/ginn v1.9.1` blocks
  twice over: the module does not exist, and neither does the tag.

### Not in this version

- `exclude` is read by Go itself and does not change which names are downloaded,
  so nothing was added for it. The block plan said "replace and exclude"; only
  replace turned out to be a check worth making, and I said so rather than ship
  the second half as decoration.

### Tests

- New `test/go-replace.js`: a module replacement checked once at its target, a
  folder replacement skipped entirely, the block form read clause by clause, an
  offline run where the fake replacement blocks and neither the replaced module
  nor the local folder appears, and a real replacement that passes. All
  thirty-two suites green.

## 1.17.0 - 2026-12-30

A bare word in a version field is a tag, and a tag can be missing.

### Added

- npm dist-tags are resolved. `"typescript": "latest"` now says which version
  that is; `"uuid": "next"` blocks because the package has no such tag, and the
  reason lists the tags it does have: "no tag \"next\" on this package (tags:
  legacy-12, legacy-11, legacy-13, latest)".
- `latest` is answered from the bundled popular list when there is one, so the
  common case still costs no request. Any other tag costs one, and only for a
  name on that list.
- The registry's `dist-tags` are now kept in the cache and the snapshot, so an
  offline run answers the same question from the recorded answer.

### Tests

- New `test/tags.js`: a tag that exists resolves to its version, a tag that does
  not exist blocks and names the real ones, the ranges fixture carries the tag
  case as a fourth block, and a union is still not mistaken for a tag. All
  thirty-one suites green.

## 1.16.0 - 2026-12-30

A monorepo is several projects, and one run should cover them.

### Added

- `slopcheck check a b c` scans several roots in one run. Each root keeps its own
  config, its own report and its own section header; the run ends with one
  combined summary and one exit code, which is the worst of the sections.
- `--json` carries `roots: [{root, filesScanned, summary, packages}]` and the
  combined `summary`, so a caller can still tell which root a finding came from.
- A root that cannot be scanned is a failure of the run (exit 2) and is named in
  the output, never skipped quietly.
- One root is untouched: same output, no section header, same exit code.

### Tests

- New `test/multi-root.js`: two dirty roots with counts that add up, the JSON
  shape, a clean root beside a dirty one, two clean roots exiting 0, a missing
  root exiting 2, and one root behaving exactly as before. All thirty suites
  green.

## 1.15.0 - 2026-12-30

The evidence behind a version verdict, on demand.

### Added

- `slopcheck explain <name> --range <spec>` answers the version question and
  shows its working: which published version satisfies the range, or that none
  does and which version is the newest, and how many versions were compared.
  `--registry pypi` reads the spec with PEP 440 instead of npm's rules.
- `--json` carries `range: {spec, status, satisfiedBy, latest, newest, compared}`,
  and the schema allows it. Without `--range` the field is null and explain is
  exactly what it was.
- A shape the tool does not read is printed as "not checked: this tool does not
  read that shape", rather than a verdict it cannot support.

### Tests

- New `test/explain-range.js`: a range that resolves, a range that cannot, an
  unread shape, a run without `--range`, and a PyPI range judged with PEP 440.
  All twenty-nine suites green.

## 1.14.0 - 2026-12-30

A project can disagree with the defaults without forking the tool.

### Added

- `.slopcheckrc.json` takes `rules`: a rule id mapped to `block`, `warn` or
  `off`. `block` fails the run, `warn` reports the finding and lets the run pass,
  `off` turns the rule off for this project.
- A finding changed by the policy says so in its reason ("downgraded to warn by
  policy"), and `--json` carries `policy` on the package.
- A rule that is off is still counted: `summary.silencedByPolicy`, and a line in
  the report. A finding nobody can see is a finding nobody can revisit.
- An unknown rule id or an unknown severity is refused when the config loads,
  exit 2, because a typo in a policy would otherwise change nothing and say
  nothing. `slopcheck init` documents the key in the file it writes.

### Tests

- New `test/policy.js`: the same finding blocks without a policy, becomes a
  warning with `warn` and the run passes, disappears from the findings with `off`
  while the summary counts it, and both a misspelled rule id and an unknown
  severity exit 2. All twenty-eight suites green.

## 1.13.0 - 2026-12-30

A finding is worth more when it comes with the fix.

### Added

- `--fix` now repairs a range nobody can install, not just a misspelled name. The
  range becomes the newest published version, written the way that ecosystem
  writes one: `^19.3.1` in npm and Cargo, `>=2.34.2` in a requirements file.
- `--dry-run` prints each repair with the line before and after, marked
  `(version)`, and writes nothing.
- A lockfile is never rewritten: it is generated, and editing it by hand is how a
  lock and a manifest drift apart. The manifest is the place to change.
- A range that already resolves is left alone, so a fix run touches only what is
  actually broken.

### Tests

- New `test/range-fix.js`: a dry run that writes nothing, a real fix across npm,
  PyPI and Cargo in one run, a satisfiable range and a satisfiable requirement
  left untouched, a lockfile left untouched, and a second run that exits 0. All
  twenty-seven suites green.

## 1.12.0 - 2026-12-30

The lockfiles that were still ignored.

### Added

- `poetry.lock` and `uv.lock` are read: every `[[package]]` block, with its name
  and line. A block that points at a folder (`type = "directory"`,
  `source = { editable = "." }`) is the project's own code, not a published
  package, so it is skipped.
- `Cargo.lock` is read, and only a package that came from a registry counts. The
  crate itself has no source line and a git fork has a git source, so neither is
  checked as a name on crates.io.
- `Pipfile.lock` is read, both `default` and `develop`.
- `go.sum` is read. A module has two lines there, the zip hash and the go.mod
  hash; the module is reported once.
- Every name from these files is marked `(lock)` in the report, and none of them
  is treated as a pin: a locked version came from a registry by definition.

### Tests

- New `test/more-locks.js`: a local poetry block and an editable uv block are
  skipped, a Cargo crate itself and a git fork are skipped while a registry crate
  is read, go.sum counts a module once, an offline end-to-end run over
  `fixtures/lockfiles` blocks one fake name per file, and no lockfile name is
  ever treated as a pin. All twenty-six suites green.

## 1.11.0 - 2026-12-30

A name is only checked if the line it sits on is read.

### Added

- `package.json` `overrides` and yarn's `resolutions` are read. A made-up name
  forced through either one is installed like any other, and now blocks like any
  other. Nested override objects and selector keys (`**/lodash`,
  `parent/@scope/name`) are understood, and each name keeps its own line.
- `setup.cfg` `install_requires` and every list in `[options.extras_require]` are
  read, with their version specifiers, so a Python project still packaged the
  old way is checked without being converted first.
- `setup.py` is read for the quoted requirements in `install_requires`,
  `extras_require` and `tests_require`. It is read as text and never executed: a
  dict key is not a package, a sentence in the description is not a package, and
  a name assembled at runtime is not invented by the parser.

### Tests

- New `test/hidden.js`: overrides as a string, as a nested object and as a scoped
  key, resolutions with a selector, setup.cfg with extras, setup.py with a dict
  key and a runtime name that must not appear, and an offline end-to-end run over
  `fixtures/hidden` where five planted names block with their own file and line.
  All twenty-five suites green.

## 1.10.0 - 2026-12-30

The same range check, in Python and Rust, with each language's own rules.

### Added

- A PyPI specifier is judged against the releases PyPI publishes.
  `requests>=3.0` blocks while the newest release is 2.34.2, and the reason
  names it. PEP 440's `==`, `!=`, `>=`, `<=`, `>`, `<`, `~=` and `==1.2.*` are
  read; a prerelease, post or dev bound, and `===`, are reported as not checked.
- A Cargo requirement is judged against the versions crates.io publishes, with
  Cargo's grammar: a bare `"1.2"` means `^1.2`, not `1.2.x`, and clauses may be
  separated with a comma. `serde = "99.0"` blocks while the newest is 1.0.x. A
  yanked version is not counted as available.
- The three range counts in `--json` and in the terminal report now cover npm,
  PyPI and Cargo.

### Tests

- `test/ranges.js` grows a case per PEP 440 shape, a case per Cargo shape, and a
  test that the same string `1.2` is a caret in Cargo and a `1.2.x` range in npm.
  `fixtures/ranges` now carries a `requirements.txt` and a `Cargo.toml` with one
  impossible requirement each. All twenty-four suites green.

## 1.9.0 - 2026-12-30

A range is a set of versions, and sometimes nothing published is inside it.

### Added

- A dependency range is judged against the versions the registry publishes.
  `"react": "^20.0.0"` blocks when the newest published version is 19.3.1, and
  the reason names it: "no published version satisfies ^20.0.0 (latest is
  19.3.1)". 1.8.0 checked one exact pin; this checks the range around it.
- Caret, tilde, x-ranges, comparisons, hyphen ranges, partial versions and
  wildcards are resolved. npm's prerelease rule is followed: a prerelease only
  matches a range that names one of the same major.minor.patch, so `^4.17.0`
  does not pull in `5.0.0-beta.1`.
- A union (`||`), a tag (`latest`), an alias (`npm:`), `git+`, `file:` and
  `workspace:` are reported as not checked, never as wrong. A spec that names a
  place rather than a version is not reported as a range at all.
- `--json` carries `range: {spec, status, satisfiedBy}` per package and
  `summary.rangesChecked`, `rangesUnsatisfiable`, `rangesUnchecked`. The terminal
  report says how many ranges it checked, and how many it could not.

### Speed

- `data/top-npm.json` now carries the latest published version of each popular
  name, so a range the latest version fits costs no request at all. Only a range
  the latest version does not fit costs one request, and then the full published
  list decides it. A project of 60 popular names with fitting ranges still scans
  with zero requests, in about 40ms.

### Tests

- New `test/ranges.js`: every shape it judges and every shape it refuses, the
  prerelease rule, the verdict for a satisfied, empty and unread range, an
  offline end-to-end run over `fixtures/ranges`, and a check that a fitting range
  on a popular name makes no request. All twenty-four suites green.

## 1.8.0 - 2026-12-30

A name that exists can still be asked for at a version that does not.

### Added

- An exact pinned version is checked against the registry: `"lodash": "9.9.9"`,
  `requests==9.9.9` and `serde = "=9.9.9"` block, and the reason names the
  registry that was asked. 1.7.0 did this for Go; now all four ecosystems do.
- Only exact pins are checked. `^4.17.21`, `>=1.2,<2`, `1.26.*`, `"1.2"` and
  Cargo's bare `"1.0"` (which means `^1.0`) are ranges, so they are left alone.
  A range is a question with more than one right answer, and guessing one would
  be a false positive waiting to happen.
- A pin nobody could check is `unknown`, not `ok`, and the run exits 2:
  "well known package, but pinned version 4.17.20 was not checked".

### Fixed

- Two names that appeared in both a manifest and a lock file lost the manifest's
  version when they were de-duplicated. A manifest pin is now the version that
  gets checked; a lock entry only says what was installed, and an installed
  version came from a registry by definition.
- The README said the test suite was three suites. It is twenty-three.

### Tests

- New `test/versions.js`: what counts as a pin in each of the four manifest
  shapes, what does not, the verdict for a published, missing and unchecked
  version, and an offline end-to-end run over `fixtures/pins`, which carries one
  real pin and one invented pin in each of npm, PyPI and Cargo. All twenty-three
  suites green.

## 1.7.0 - 2026-12-30

The same evidence everywhere, and two blind spots closed.

### Added

- Go: a pinned version is checked. `require github.com/spf13/cobra v9.9.9` blocks
  when that tag was never published, because the build would fail at download
  time. Only released tags (`vX.Y.Z`) are asked about; a pseudo-version resolves
  from a commit, not a tag, so it is left alone.
- A Go version that could not be checked is `unknown`, not `ok`, and says so:
  "module exists, but v1.8.0 was not checked".

### Fixed

- Scoped npm packages had no download counts at all, because the bulk endpoint
  refuses scoped names. They are now asked one at a time, so `@types/node` gets
  its 703M/week instead of "downloads unknown".

### Tests

- Ecosystems suite: a missing version blocks, a published one passes, an
  unchecked one is unknown, and a pseudo-version is never looked up. The offline
  suite now expects scoped names to resolve. 140 checks across twenty-two suites.

## 1.6.0 - 2026-12-30

A project with old problems can adopt it without fixing everything first.

### Added

- `--save-baseline <file>`: writes the names that are blocked or warned right now.
- `--baseline <file>`: those names are still reported, marked `ACCEPT`, and no
  longer fail the build. Anything not in the file still does.
- `--json` carries `accepted` on every package and `summary.accepted`; the
  terminal counts exclude accepted names so the numbers match the exit code.

### Fixed

- A baseline that cannot be read, or is not JSON, exits 2 with the reason
  instead of being treated as empty.

### Tests

- A baseline suite: save then accept, a new name still fails, a missing or broken
  file exits 2, and the JSON marks what was accepted. 136 checks across
  twenty-one suites.

## 1.5.0 - 2026-12-30

The guard looks at what the command is about to install.

### Changed

- `guard` reads the command for `-r` / `--requirement` and scans that manifest's
  folder instead of wherever the shell happens to be. `slopcheck guard --
  pip install -r backend/requirements.txt` scans `backend` and says so.
- Several `-r` files are each scanned, and the first one that is not clean stops
  the run.
- A path that does not exist is not treated as a target, so a stray `-r` in a
  command cannot point the scan at nothing.
- `-c` is no longer read as a constraints file: to `sh` it means "run this
  string", and guessing wrong pointed the scan at the wrong folder. This was
  found by the test, not in the field.

### Tests

- A guard suite: `-r` points the scan at the right folder and blocks,
  `--requirement=` works, a clean target runs with the exit code passed through,
  no manifest means the current folder, a command that cannot start exits 2, and
  two manifests with one dirty still refuses. 132 checks across twenty suites.

## 1.4.0 - 2026-12-30

A pull request job can check the change, not the whole tree.

### Added

- `--changed [ref]`: scan only the files changed since `ref` (default `HEAD`),
  using `git diff --name-only` plus untracked files. The header says what was
  compared, and `--json` carries `changed: {ref, files}`.
- An unchanged tree prints "nothing changed since HEAD, nothing to check" and
  exits 0. Outside a repository, or with a ref git cannot resolve, it exits 2
  with git's own message rather than pretending it checked something.

### Changed

- `filesScanned` now counts the files actually read. With `--changed` that is
  the changed set, not the whole tree.
- The argument parser was rewritten around a table of flags: a flag that takes a
  value can no longer swallow the next flag, and `--flag=value` works everywhere.

### Tests

- A changed suite driving real git repositories: only the changed file is
  scanned, a committed fake is not reported again, an unchanged tree passes, an
  explicit ref works, a bad ref and a missing repository exit 2, and the JSON
  carries the ref and the count. 126 checks across nineteen suites.

## 1.3.0 - 2026-12-30

Fixing is something you can look at before you agree to it.

### Added

- `--dry-run`: with `--fix`, prints every change it would make - the file, the
  line, and the line before and after - and writes nothing. Exit code stays 1
  while anything is blocked.
- `--fix` now prints that same list while it works, instead of a bare
  "fixed lodahs -> lodash". You see the line that changed, not just the name.
- The fix plan is worked out completely before any file is written, so a run
  that fails halfway cannot leave a project half-rewritten.

### Tests

- The fix suite now runs a dry run first and asserts the files are untouched,
  then the real fix, then the clean re-scan. The flags suite covers `--dry-run`
  like every other flag. 121 checks across eighteen suites.

## 1.2.0 - 2026-12-30

A report you can hand to someone who is not going to run a terminal.

### Added

- `--html <file>`: one self-contained HTML report. Counts, a proportional bar,
  the table with the file and line of every finding, and a footer naming the
  config used, what it ignored, and how many answers came from the snapshot.
  No scripts, no external assets, nothing fetched when it opens, so it works
  from a download folder or an email attachment.
- Everything in the report is escaped: a package name or a registry message
  cannot become markup.

### Tests

- An html suite: a real blocked scan written to a file, a clean scan, a hostile
  name and reason that must be escaped, and the provenance line. 121 checks
  across eighteen suites.

## 1.1.0 - 2026-12-30

Two more registries: Rust and Go.

### Added

- `Cargo.toml`: `[dependencies]`, `[dev-dependencies]`, `[build-dependencies]`,
  `[workspace.dependencies]`, `[target.*.dependencies]`, the table form
  (`[dependencies.serde]`), and `package = "..."` renames, where the renamed
  crate is the one that installs.
- `go.mod`: the `require` block and the single-line `require`, including
  `// indirect`. The standard library and the main module are skipped, because
  neither is a download.
- crates.io and the Go module proxy, with the same cache, rate limiting, bulk
  behaviour and offline snapshot as the other two registries.
- A crates rule that understands `-` and `_` as the same character, because
  crates.io does: `serde-json` is `serde_json`, and saying otherwise would be a
  false positive on a real crate.
- Go is existence-only, on purpose: a module path is a URL, so a typo does not
  resolve and the proxy's 404 is the answer. `docs/RULES.md` explains why.
- `data/top-crates.json`: the 300 most downloaded crates.
- The demo app now carries a `Cargo.toml` and a `go.mod`, so the demo shows all
  four registries blocking something: `4 blocked · 0 warned · 4 ok`.

### Tests

- An ecosystems suite: Cargo sections, tables and renames; go.mod require blocks,
  indirect lines, stdlib and self; the crates `-`/`_` rule; Go existence; a full
  offline run over a Cargo + Go project; and the four-registry demo. 116 checks
  total across seventeen suites.

## 1.0.0 - 2026-12-30

The contract stops moving.

### Added

- `docs/STABLE.md`: the commands, flags, exit codes, JSON fields, rule ids,
  verdicts, config keys and Action inputs that will not change without a 2.0.0,
  and the list of things this promise does not cover.
- `docs/DEMO.md`: the ninety-second demo, with the expected output of every
  command in it.
- `docs/PUBLISH.md`: the six steps that need your own accounts, in order, with
  the commands.

### Changed

- Version 1.0.0. No behaviour changed in this release; that is the point.

### Verified for this release, from a clean unzip of the release ZIP

- `npm test`: sixteen suites, 105 checks, offline.
- `check demo-app`: two blocked, exit 1.
- `check demo-app --fix`, then `npm install`, then the server answers
  `[[1,2],[3,4],[5,6]]`.
- `guard -- npm install` refuses while the names are blocked, and passes the
  command's exit code through when they are not.
- `explain lodahs` exits 1, `explain lodash` exits 0.
- `--sarif` writes 2.1.0 with the right rule ids and lines.
- A cold cache with `--offline` still blocks, from the bundled snapshot.
- The composite action's own shell block runs: `blocked=2` on a fake name,
  `verdict=ok` on a clean project, `verdict=error` on a bad path.
- The hook installs into a real git repository, and refuses a staged typo.

### What is still only yours

- The push, the tag, the npm publish, the video, the Devfolio form.
- Windows. Nothing here has run on a Windows machine.
- The Action on GitHub itself.

## 0.9.1 - 2026-12-30

What a stranger's repository found. Eight false positives, found by scanning
webpack, a React example app and Flask, all fixed and all now tests.

### Fixed

- A JSDoc type import (`/** @typedef {import("estree").Node} */`) was read as a
  dependency. Comments are now stripped before anything is matched, and a
  specifier has to look like a package name.
- A string containing `require(` - `"[HMR] unexpected require(" + module.id + ")"`
  - was read as a dependency. It is a string.
- A code sample inside a Python docstring was read as an import.
- Prose that starts with "from the ..." or "import name of your application" was
  read as an import. A line now has to be shaped like an import statement.
- `_pytest` and `_typeshed` (internals of other packages) and `tomllib` (the
  standard library) were reported as missing packages.
- A project's own modules were reported as packages to install. Any name that
  lives in the tree being scanned is skipped.
- `classifiers = ["Programming Language :: Python"]` in `pyproject.toml` was read
  as a dependency list.
- `lodash-es`, `less-loader`, `jest-diff` and `prettier-2` were warned about for
  being two edits from another package. A package with a real audience of its own
  is not worth a warning.

### Added

- An import that only appears in a test file warns instead of blocking, and the
  report says "imported only from test files". A local fixture and a typo look
  the same from the outside; only one of them should stop a build.
- `docs/runs/`: the three scans recorded, with counts, timings and what each one
  found.
- `test/regress.js`: all eight fixes above, each as a test.

### Results

| Project | Names | Blocked | Warned | Cold cache |
| --- | --- | --- | --- | --- |
| webpack 5.97.1 | 100 | 0 | 1 | 3.0 s |
| React example app | 16 | 0 | 0 | 0.3 s |
| Flask 3.1.0 | 41 | 0 | 5 | 0.3 s |

### Tests

- 105 checks total across sixteen suites.

## 0.9.0 - 2026-12-30

Someone else can use it without asking.

### Added

- `docs/RULES.md`: every rule with its id, an example, and a plain sentence about
  what it does not catch. A test fails if a rule exists that the page does not
  describe.
- `schema/check.schema.json` and `schema/explain.schema.json`: the JSON contract,
  written down.
- `src/schema.js`: a small validator for the subset of JSON Schema those two use
  (type, required, properties, additionalProperties, items, enum, minimum,
  pattern, anyOf, $ref). It is not a general validator, and it says so.
- `--json` output now carries `rule` on every package and `source` on every
  occurrence, so `check --json` and `--json-file` are the same shape.
- `test/flags.js`: every flag in `--help` is exercised, and every flag the tool
  accepts appears in `--help`. Neither list can drift.
- `test/paths.js`: spaces and unicode in a path, a trailing slash, `..`, a single
  relative file, a missing path, and forty levels of nesting.
- `test/schema.js`: the real output checked against the schemas, and the
  validator proved to reject a bad verdict and a missing field.

### Changed

- `--help` fits one screen and is grouped: usage, flags, config, exit codes,
  examples.

### Tests

- Four new suites. 96 checks total across fifteen suites.

### Honest limit

- Windows is still untested. The path suite covers the portability cases that can
  be tested on Linux (spaces, unicode, separators in reports, deep nesting), but
  nothing here has run on a Windows machine.

## 0.8.0 - 2026-12-30

It catches the tricks that are not one keystroke.

### Added

- Lookalike characters are folded before distance is measured (`0`/`o`, `1`/`i`/`l`,
  `5`/`s`, `3`/`e`), so `b0to3` is one step from `boto3` and `jeIlyfish` one from
  `jellyfish`. Raw distance is still used when it is smaller.
- A trailing plural is ignored, so `chalks` is one step from `chalk`.
- A new rule, `scope-typo`: a scope one edit from a scope people actually use
  (`@tyeps/lodash` against `@types`). Block, and suggest `@types/lodash` when the
  package inside the scope is real. Scopes that are known are never flagged, so
  `@babel/core` and `@types/node` stay clean.
- `test/corpus.js`: fourteen real incidents replayed through the rules with the
  registry shape each one had, plus five real packages next to them that must
  stay clean.

### Tests

- 9 incidents blocked, 5 real packages left alone; every block names the package
  it probably meant, and never itself. 74 checks total across eleven suites.

## 0.7.0 - 2026-12-30

It runs without anyone remembering to run it.

### Added

- `slopcheck hook install`: writes a marked block into `.git/hooks/pre-commit`.
  It only scans when the staged change touches a manifest or a source file.
- `slopcheck hook remove`: takes only the slopcheck block out, leaving a hook
  someone else wrote untouched.
- `--force` for `hook install`: appends the slopcheck block to an existing hook
  instead of replacing it. Without `--force`, install refuses and says why.
- The hook falls back to the path it was installed from, and if the tool has
  disappeared since, it says so and lets the commit through.

### Changed

- `guard` now passes its own flags to the scan (`slopcheck guard --offline --
  npm install`), prints the exact command it refused, and passes the command's
  exit code through unchanged. A command that cannot start exits 2.

### Tests

- A hook suite driving real git repositories: install writes an executable
  marked hook; a staged typo fails the hook and the fix passes; an unrelated
  commit skips the scan entirely and prints nothing; install is idempotent;
  remove deletes a hook it created and preserves one it did not; outside a
  repository it fails cleanly; guard blocks, then passes exit code 3 through.
  59 checks total.

### Honest limit

- This machine sets `core.hooksPath=/dev/null`, which disables git hooks, so the
  tests run the hook script directly against a staged index instead of through
  `git commit`. The untested part is git calling the file, which is git's
  contract, not our code.

## 0.6.0 - 2026-12-30

Fast enough to leave on, and honest with no network.

### Added

- `data/snapshot.json`: 105 recorded registry answers shipped with the tool, so
  `--offline` gives a verdict on a cold cache instead of "unknown". The report
  says how many answers came from it and when it was recorded.
- `slopcheck update-db [names]`: re-records the snapshot from the live
  registries. Refuses cleanly on a read-only install.
- `slopcheck update-db` is in the scripts as `npm run update-db`.

### Changed

- Registry lookups run in a pool of eight, 25ms between starts, with the 429
  retry kept.
- Download counts come from one bulk call per hundred names, not one call each.
- A name on the popular list is never looked up: it is real by definition. That
  removes most of the requests on a typical project.
- `judgeNpm` and `judgePypi` decide a popular name before they need a registry
  answer, so offline works for known names.

### Measured here

- 300 popular names: 43ms, zero requests.
- Express's own 47 names, cold cache: 0.99s. Warm: 46ms.
- `update-db` over 105 names: 3.9s.

### Tests

- An offline suite: the snapshot is dated and well formed and stays under 3 MB, a
  cold cache with `--offline` blocks the demo names, an unrecorded name stays
  unknown and exits 2, the pool keeps order and caps at six, bulk downloads read
  from the cache and skip scoped names, and 60 popular names scan with zero
  requests. 52 checks total.

## 0.5.0 - 2026-12-30

It shows up where the work happens: the pull request.

### Added

- `--sarif [file]`: writes SARIF 2.1.0 (default `slopcheck.sarif`) with one result
  per finding, the rule id, the level and the exact file and line.
- `--github-annotations`: emits `::error` / `::warning` workflow commands so the
  diff carries the finding without code scanning being switched on. On by
  default inside Actions, off elsewhere, `--no-annotations` turns it off.
- `--json-file <path>`: the JSON report, written while the table still prints.
- Action v2: inputs `path`, `fail-on`, `max-lock`, `sarif-file`, `annotations`,
  `args`; outputs `blocked`, `warned`, `verdict`, `sarif-file`; the SARIF and the
  annotations come from the same run.
- The self-test workflow gains a job that proves the SARIF file parses, and a
  commented code scanning upload step.

### Tests

- A SARIF suite: required fields, rule ids that exist, relative URIs, line
  numbers, an empty document for a clean scan, the annotation format, and the
  JSON file the action reads.
- An action suite that extracts the composite action's own shell block from
  `action.yml` and runs it with the environment GitHub gives it: a fake name
  fails with `blocked=2`, a clean project passes with `verdict=ok`, a missing
  path sets `verdict=error`. 44 checks total.

### Honest limits

- The SARIF is checked against the fields 2.1.0 requires, not through a full JSON
  Schema validator. The schema itself is 55 KB and was not vendored.
- The action has still never run on GitHub. `docs/ACTION.md` lists the five things
  to check on the first push.

## 0.4.0 - 2026-12-30

It checks the install now, not only the wish.

### Added

- `package-lock.json` and `npm-shrinkwrap.json`, both the v1 dependency tree and
  the v2/v3 `packages` map.
- `yarn.lock` (v1 and berry specifier lines) and `pnpm-lock.yaml` (`packages`
  and `snapshots`).
- `pyproject.toml` (`[project] dependencies`, optional dependency arrays,
  `[tool.poetry.dependencies]`) and `Pipfile` (`[packages]`, `[dev-packages]`).
- Lockfile hits are labelled `(lock)` in the report, and `--json` carries the
  source of every occurrence.
- `--max-lock <n>`: how many lockfile-only names to check, default 400, `0` for
  all. The skipped tail is counted in the summary, never dropped quietly.

### Changed

- One name found in three files is still one row, and the row now shows where
  each occurrence came from.

### Tests

- A lockfile suite: a typo that exists only in the lockfile blocks with the lock
  line, every new format is read, and a 2,000-entry lockfile is read in about
  15ms with its tail counted. 32 checks total.

## 0.3.0 - 2026-12-30

The tool can now show its work.

### Added

- `slopcheck explain <name>`: one card with the registry facts (age, latest
  version, maintainers, downloads), the three nearest popular names with their
  edit distance, and the sentence explaining the rule that decided.
- `--registry npm|pypi` picks the registry; npm is the default, and when a name
  is missing from npm but present on PyPI the card says so.
- `explain --json` returns the same card as data.
- Every verdict now carries a rule id (`security-holding`, `near-name`,
  `not-on-registry`, `new-and-thin`, `clean`, `unknown`), and each rule has one
  plain sentence. The ids are the backbone of the rules page in 0.9.0.
- Exit codes match `check`: 0 ok, 1 blocked, 2 unknown.

### Tests

- An explain suite: blocked name, clean name, PyPI, the JSON shape, a cold cache
  exiting 2, and a check that `explain` and `check` agree on every name in the
  fixture. 28 checks total.

## 0.2.0 - 2026-12-30

A repo can now disagree with the tool without forking it.

### Added

- `.slopcheckrc.json`, found in the scanned folder or any folder above it, with
  `ignore`, `ignorePaths`, `failOn`, `offline` and `cache`. Comments are allowed,
  so the file can explain itself.
- `slopcheck init` writes a commented starter config and refuses to overwrite one.
- `--no-config` runs as if no config file existed.
- The report header names the config file it used, and a run that silenced
  something says how many names it ignored. `--json` carries the list.

### Changed

- An ignored name is not looked up at all, so a silenced project is also faster.
- Unknown keys and malformed files stop the run with exit 2 and name the problem,
  instead of being ignored.

### Tests

- A config suite: init, ignore (bare and `npm:`-prefixed), `--no-config`,
  `ignorePaths`, `failOn` from the file, the flag beating the file, bad JSON and
  an unknown key. 22 checks total.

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
