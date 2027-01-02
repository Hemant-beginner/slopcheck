# Migration guide

What changed at every major, and the releases inside it. Generated from the structured
changelog entries by `scripts/migration-guide.js`; the prose changelog remains the page
to read for the reasoning.

## 0.x

11 release(s) in this major: 0.1.0, 0.1.1, 0.2.0, 0.3.0, 0.4.0, 0.5.0, 0.6.0, 0.7.0, 0.8.0, 0.9.0, 0.9.1.

Changes to behaviour, oldest first:

- 0.2.0: An ignored name is not looked up at all, so a silenced project is also faster.
- 0.2.0: Unknown keys and malformed files stop the run with exit 2 and name the problem, instead of being ignored.
- 0.4.0: One name found in three files is still one row, and the row now shows where each occurrence came from.
- 0.6.0: Registry lookups run in a pool of eight, 25ms between starts, with the 429 retry kept.
- 0.6.0: Download counts come from one bulk call per hundred names, not one call each.
- 0.6.0: A name on the popular list is never looked up: it is real by definition. That removes most of the requests on a typical project.
- 0.6.0: judgeNpm and judgePypi decide a popular name before they need a registry answer, so offline works for known names.
- 0.7.0: guard now passes its own flags to the scan (slopcheck guard --offline -- npm install), prints the exact command it refused, and passes the command's exit code through unchanged. A command that cannot start exits 2.
- 0.9.0: --help fits one screen and is grouped: usage, flags, config, exit codes, examples.

## 1.x (2026-12-30)

The major itself:

- docs/STABLE.md: the commands, flags, exit codes, JSON fields, rule ids, verdicts, config keys and Action inputs that will not change without a 2.0.0, and the list of things this promise does not cover.
- docs/DEMO.md: the ninety-second demo, with the expected output of every command in it.
- docs/PUBLISH.md: the six steps that need your own accounts, in order, with the commands.

20 release(s) in this major: 1.0.0, 1.1.0, 1.2.0, 1.3.0, 1.4.0, 1.5.0, 1.6.0, 1.7.0, 1.8.0, 1.9.0, 1.10.0, 1.11.0, 1.12.0, 1.13.0, 1.14.0, 1.15.0, 1.16.0, 1.17.0, 1.18.0, 1.19.0.

Changes to behaviour, oldest first:

- 1.0.0: Version 1.0.0. No behaviour changed in this release; that is the point.
- 1.4.0: filesScanned now counts the files actually read. With --changed that is the changed set, not the whole tree.
- 1.4.0: The argument parser was rewritten around a table of flags: a flag that takes a value can no longer swallow the next flag, and --flag=value works everywhere.
- 1.5.0: guard reads the command for -r / --requirement and scans that manifest's folder instead of wherever the shell happens to be. slopcheck guard -- pip install -r backend/requirements.txt scans backend and says so.
- 1.5.0: Several -r files are each scanned, and the first one that is not clean stops the run.
- 1.5.0: A path that does not exist is not treated as a target, so a stray -r in a command cannot point the scan at nothing.
- 1.5.0: -c is no longer read as a constraints file: to sh it means "run this string", and guessing wrong pointed the scan at the wrong folder. This was found by the test, not in the field.

## 2.x (2026-12-30)

The major itself:

- docs/CONTRACT.md: the exit codes mean one thing each - 0 clean, 1 a finding at the --fail-on level, 2 something could not be checked or the command could not run. 2 is never "clean" and never "broken".
- --json on check and explain carries schemaVersion: 2. The schemas are schema/check.schema.json and schema/explain.schema.json, and the test suite validates both outputs against them.
- Every package in check --json carries evidence: the registry, whether the name was found, missing, bundled (on the shipped popular list, so no request was needed) or not-checked, the latest version if one was seen, the weekly downloads, the range and its status, and the policy that changed the verdict if one did. An ok with evidence.name: "not-checked" is not a clean bill of health, and the exit code agrees.

10 release(s) in this major: 2.0.0, 2.1.0, 2.2.0, 2.3.0, 2.4.0, 2.5.0, 2.6.0, 2.7.0, 2.8.0, 2.9.0.

Changes to behaviour, oldest first:

- 2.8.0: Several roots are scanned at the same time instead of one after another. The output, the order of the sections and the exit code are unchanged.

## 3.x (2026-12-30)

The major itself:

- --record <file> saves every registry answer a run used. --replay <file> runs the same scan with the network off and those answers in hand: the same verdicts, the same reasons, the same counts, the same exit code. A review tomorrow does not depend on what the registry says tomorrow.
- schemaVersion: 3 on check, explain, audit and check --fix, with the fix plan, the parents, the suppressions and the expiry evidence all inside the contract rather than beside it.
- docs/CONTRACT.md describes the replay promise, the exit-code table and what a consumer may rely on.

10 release(s) in this major: 3.0.0, 3.1.0, 3.2.0, 3.3.0, 3.4.0, 3.5.0, 3.6.0, 3.7.0, 3.8.0, 3.9.0.

Changes to behaviour, oldest first:

- 3.0.0: A replay that does not cover a name reports it unchecked and exits 2, exactly like a cold offline run. The bundled snapshot still answers what it can: it is evidence too.
- 3.8.0: One baseline reader (src/policy.js) now serves both the scan and the linter, so the two can never disagree about what a baseline says.
- 3.9.0: The scan runs a window of names at a time (at least 200, jobs times a hundred) instead of holding every answer for every name at once. What accumulates across windows is the verdicts, which are small, and the cache, which is written once at the end. --jobs, --max-names, --record and --replay all behave as they did.
- 3.9.0: --json carries summary.windows, so a run says how many windows it took.

## 4.x (2026-12-30)

The major itself:

- Schema 4 on check, explain, audit, check --fix, doctor and policy lint. It adds what the scan knows about a project: the private scopes and the age policy (privateScoped, minAgeDays, ageJudged, ageUnchecked, each package's age), decisions with dates (baselineExpired), and how the run was run (jobs, windows). docs/CONTRACT.md states what 4 adds and what it keeps from 3, including the replay promise.
- Four first-class outputs from one scan. JSON, SARIF 2.1.0, JUnit XML and HTML are produced from the same findings. On a multi-root run SARIF now gets one run per root and JUnit one suite per root, so each root's findings stay attached to that root.
- A measured performance envelope, docs/PERFORMANCE.md: the numbers, the method that produced them, and the limits - including that a million-name tree has not been measured and no number is claimed for it.

10 release(s) in this major: 4.0.0, 4.1.0, 4.2.0, 4.3.0, 4.4.0, 4.5.0, 4.6.0, 4.7.0, 4.8.0, 4.9.0.

Changes to behaviour, oldest first:

- 4.0.0: Schema 4 on check, explain, audit, check --fix, doctor and policy lint. It adds what the scan knows about a project: the private scopes and the age policy (privateScoped, minAgeDays, ageJudged, ageUnchecked, each package's age), decisions with dates (baselineExpired), and how the run was run (jobs, windows). docs/CONTRACT.md states what 4 adds and what it keeps from 3, including the replay promise.
- 4.0.0: Four first-class outputs from one scan. JSON, SARIF 2.1.0, JUnit XML and HTML are produced from the same findings. On a multi-root run SARIF now gets one run per root and JUnit one suite per root, so each root's findings stay attached to that root.
- 4.0.0: A measured performance envelope, docs/PERFORMANCE.md: the numbers, the method that produced them, and the limits - including that a million-name tree has not been measured and no number is claimed for it.
- 4.5.0: The hook blocks are marked with the hook's name (slopcheck hook (pre-commit)), so the two hooks cannot mistake each other for themselves. A hook written by an earlier version still contains its block, so hook install replaces it.

## 5.x (2026-12-30)

The major itself:

- Schema 5 on every JSON output. It adds what the tool knows about a change and about a group of scans: check --json carries diff: {ref, added, checked} and summary.diffSkipped; report --merge --json has its own schema (schema/merge.schema.json) with sources, one summary, and packages carrying every root they were found in; and doctor, policy lint, cache and benchmark are in the contract with their checks and cases.
- A written compatibility promise for 5.x in docs/CONTRACT.md: nothing is removed within the major, additions are allowed and readers ignore unknown keys, the exit codes keep their meaning, a verdict never becomes quieter without the changelog saying which findings change, and the replay promise holds.

10 release(s) in this major: 5.0.0, 5.1.0, 5.2.0, 5.3.0, 5.4.0, 5.5.0, 5.6.0, 5.7.0, 5.8.0, 5.9.0.

Changes to behaviour, oldest first:

- 5.0.0: Schema 5 on every JSON output. It adds what the tool knows about a change and about a group of scans: check --json carries diff: {ref, added, checked} and summary.diffSkipped; report --merge --json has its own schema (schema/merge.schema.json) with sources, one summary, and packages carrying every root they were found in; and doctor, policy lint, cache and benchmark are in the contract with their checks and cases.
- 5.0.0: A written compatibility promise for 5.x in docs/CONTRACT.md: nothing is removed within the major, additions are allowed and readers ignore unknown keys, the exit codes keep their meaning, a verdict never becomes quieter without the changelog saying which findings change, and the replay promise holds.

## 6.x (2026-12-30)

The major itself:

- Schema 6 on every JSON output. ecosystem is now one of npm, pypi, cargo, go, rubygems, packagist, in check --json and in a merged report. docs/CONTRACT.md states what 6 adds: six ecosystems, the two new rules (too-new, wrong-ecosystem), what a run could not do (--timeout produces unknown with the reason, summary.failOnUnknown records what the project asked an unchecked name to mean), and the diagnostics' stable shapes.
- A written compatibility promise for 6.x: nothing removed within the major, additions allowed and readers ignore unknown keys, exit codes keep their meaning, a verdict never becomes quieter without the changelog naming the findings it changes, a new ecosystem is an addition and never changes which registry checks a name, and the replay promise holds.

10 release(s) in this major: 6.0.0, 6.1.0, 6.2.0, 6.3.0, 6.4.0, 6.5.0, 6.6.0, 6.7.0, 6.8.0, 6.9.0.

Changes to behaviour, oldest first:

- 6.0.0: Schema 6 on every JSON output. ecosystem is now one of npm, pypi, cargo, go, rubygems, packagist, in check --json and in a merged report. docs/CONTRACT.md states what 6 adds: six ecosystems, the two new rules (too-new, wrong-ecosystem), what a run could not do (--timeout produces unknown with the reason, summary.failOnUnknown records what the project asked an unchecked name to mean), and the diagnostics' stable shapes.
- 6.0.0: A written compatibility promise for 6.x: nothing removed within the major, additions allowed and readers ignore unknown keys, exit codes keep their meaning, a verdict never becomes quieter without the changelog naming the findings it changes, a new ecosystem is an addition and never changes which registry checks a name, and the replay promise holds.

## 7.x (2026-12-30)

The major itself:

- Schema 7: the eight ecosystems (maven and nuget join the six), provenance (evidence.provenance, summary.provenance), the maintainer record (evidence.maintainers, summary.maintainerChanges), the policy in force (policyFile) and the lock comparison (schema/diff-lock.schema.json) are all in the contract, and docs/CONTRACT.md states what schema 7 adds, the promise for 7.x and what a 6.x reader does with a 7.x document.
- Every JSON document the tool writes now says schemaVersion: 7: check, explain, audit, fix, merge, diff-lock, doctor, policy lint, cache and benchmark.
- The corpus now covers eight ecosystems: an npm app, a Django app, a Rust CLI and a Go service join Rails, Laravel, Symfony, Spring PetClinic and the ASP.NET Core API.

10 release(s) in this major: 7.0.0, 7.1.0, 7.2.0, 7.3.0, 7.4.0, 7.5.0, 7.6.0, 7.7.0, 7.8.0, 7.9.0.

Changes to behaviour, oldest first:

- 7.0.0: Nothing is removed and no verdict changes. The new keys are additions, and a reader that ignores keys it does not know needs no change at all.

## 8.x (2026-12-30)

The major itself:

- Schema 8: registries (the endpoints and feeds in force, and where a credential came from, never the credential), sbom (the inventory this run wrote) and fix (the ecosystems a name fix and a range fix actually cover) are in the contract.
- docs/CONTRACT.md states what schema 8 adds, the promise for 8.x, and what a 7.x reader does with an 8.x document.
- Every JSON document the tool writes now says schemaVersion: 8.

10 release(s) in this major: 8.0.0, 8.1.0, 8.2.0, 8.3.0, 8.4.0, 8.5.0, 8.6.0, 8.7.0, 8.8.0, 8.9.0.

Changes to behaviour, oldest first:

- 8.0.0: Nothing is removed and no verdict changes. The new keys are additions.
- 8.8.0: A key the repository's own .slopcheckrc.json already sets is left out of the drafted policy and named in the file's header. A policy file wins over that config, so copying the key in would have silently replaced a decision the repository made for itself.
- 8.8.0: test/policy-init.js covers the monorepo draft, the refusal to overwrite, --force, --out, the skipped-key rule, an empty directory, and a scan running under the file it drafted.
- 8.9.0: An entry that recorded no names says "no names recorded for this run" instead of reporting that nothing changed. The difference between "no new names" and "nobody wrote the names down" is the point of keeping a record.
- 8.9.0: A run that changed nothing is one line on the page, not a card with two empty rows.
- 8.9.0: An empty history is exit 2 with the path in the message, and no page is written: an empty page would read as "nothing has ever gone wrong".
- 8.9.0: test/history-page.js covers the refusal on an empty and a broken history, the page's escaping of a package name that looks like markup, the no-recorded-names case, the schema, the same rows as --trend, and that the same history renders the same page.

## 9.x (2026-12-30)

The major itself:

- Every check --json report carries run: an id of 16 hex characters, at, root and version. The id is derived from the findings (ecosystem, name, verdict, rule, baseline acceptance, sorted, hashed), not from the clock or the path, so two scans of the same tree agree on any machine and a changed finding changes the id. An id that survived a change would look like nothing changed, which is worse than having none.
- report --merge carries its own run over the merged findings, and an upgraded list naming any input document it had to fill a run record into.
- A history record written by a scan carries runId, and history --json and the history page carry it through, so a page can name the run that added a name.

10 release(s) in this major: 9.0.0, 9.1.0, 9.2.0, 9.3.0, 9.4.0, 9.5.0, 9.6.0, 9.7.0, 9.8.0, 9.9.0.

Changes to behaviour, oldest first:

- 9.0.0: schemaVersion is 9. Every schema in schema/ pins it, check --json and merge --json require run, and docs/CONTRACT.md has a "Schema 9" section that says exactly what a reader gains, what a 9 reader accepts, and what an 8.x reader sees.
- 9.0.0: report --merge accepts documents written by schema 3 through 9. A 6, 7 or 8 document has no run record, so the reader derives one from that document's own packages with the same function and names the file in upgraded; a schema this reader does not know is exit 2 with the range it does know, rather than a guess.
- 9.0.0: test/run-record.js covers the id's determinism and its sensitivity to a changed verdict and acceptance, the merged run id, the 8-document upgrade and the refusal, and the run id in the history record and reading.
- 9.1.0: An unknown --format is exit 2 rather than the default table wearing a new name, and asking for --format vscode together with --json, --summary, --sarif, --junit, --html or --github-summary is exit 2: one output at a time.
- 9.1.0: A clean scan under --format vscode writes nothing to stdout. A "0 findings" banner would arrive in an editor as a diagnostic with a nonsense path.
- 9.1.0: test/format-vscode.js covers the line count against the JSON occurrences, the line number, the three severities, the empty clean output, both refusals, and that --format text is the default table.
- 9.2.0: The rule replaces near-name, near-name-two-edits and not-on-registry on a look-alike. Edit distance counts a foreign letter as one character and calls the same name a typo; the alphabet is the accurate explanation, and it is the one a person reads.
- 9.2.0: A pure ASCII name is untouched by the rule: the edit-distance rules still own it.
- 9.2.0: data/rules.json and the table in docs/RULES.md are regenerated from the rules (14 now), with a worked example for the new one.
- 9.2.0: Trimmed the blank line at the end of src/report.js that made the 9.1.0 patch carry a whitespace warning.
- 9.3.0: A refusal is never cached, and a throttle is not written to the cache: the next run asks again, because "not now" says nothing about the name.
- 9.3.0: 503 is treated as the same kind of answer as 429: the registry is asking the scan to come back, not telling it the name does not exist.
- 9.3.0: test/throttle.js stands a registry up in the test process and covers the retry that decides the verdict, the exhausted retries and their count in the reason, a real Retry-After wait, a 503, and that nothing is cached.
- 9.4.0: test/policy-diff.js covers every kind of move, the same policy against itself, a missing file and an unknown rule, and one file given instead of two.
- 9.5.0: --sbom-format defaults to cyclonedx, so a script that passes only --sbom gets the same file it got before. The stderr line now names the format it wrote.
- 9.5.0: A format this tool does not write is exit 2 and writes no file: a CycloneDX document in a file named .spdx.json would be worse than no file.
- 9.5.0: test/spdx.js covers the document's required top-level fields, the uniqueness of the ids, the relationships, the default format, that both documents describe the same purls, and the refusal.
- 9.5.0: Trimmed the blank line at the end of src/policy.js that the 9.4.0 patch warned about.
- 9.6.0: A state file nobody can read is exit 2 before the scan, and is left exactly as it was. Reporting every finding as new, or none, would both be a lie.
- 9.6.0: --state with --history is exit 2: one run keeps one memory.
- 9.6.0: test/monitor-state.js covers the first run, the second run of the same tree and its preserved dates, a genuinely new finding, a resolved one, a corrupt state file, the two-memory refusal, and an unchecked name on a first run.
- 9.7.0: A change to a file the tool does not read does not start a scan: a watcher that fires on every save is a watcher people turn off.
- 9.7.0: --watch with --json or --json-file is exit 2. A watch loop prints one report per run, and a JSON consumer reading a stream of documents fails on the second one.
- 9.7.0: test/watch.js starts the watcher for real: it checks the first scan, a manifest change and the rerun that follows it, that a README change starts nothing, and the JSON refusal.
- 9.8.0: The cache-hit counter is new: before this, a scan could say what came from the snapshot and what was asked live, but not how much it reused from the cache, which on a warm run is most of it.
- 9.8.0: test/provenance-answers.js covers a warm cache, the text line, a snapshot answer with its date, and a live answer next to a refusal from a stand-in registry in the test process.
- 9.9.0: A repository with no lock file has nothing to audit, and that is a different fact from "the audit could not run". It is reported n/a and does not fail the review. An unreadable lock is still exit 2, because that is a question nobody answered.
- 9.9.0: A policy that will not load reads as UNKNOWN and exits 2, never as clean.
- 9.9.0: test/review.js covers the blocked tree, the clean tree, a broken policy, the JSON document and the run record, and a path that does not exist.

## 10.x (2026-12-30)

The major itself:

- slopcheck contract runs every command that writes JSON and validates the document against the schema it ships: check, explain, audit, history, merge, rules, policy lint, policy init and review. A schema nobody checks against real output is a document about an intention.
- It also reads the checked-in documents in fixtures/contract/: one hand-written document per schema version from 3 to 9, each of which the current reader must accept and upgrade. A reader tested only against what today's writer writes is a reader nobody can upgrade into.
- contract --json is the same reading as data, and exits 1 when the contract and the code disagree.

11 release(s) in this major: 10.0.0, 10.0.1, 10.1.0, 10.2.0, 10.3.0, 10.4.0, 10.5.0, 10.6.0, 10.7.0, 10.8.0, 10.9.0.

Changes to behaviour, oldest first:

- 10.0.0: schemaVersion is 10. Every schema in schema/ pins it, docs/CONTRACT.md has a "Schema 10" section stating what is frozen, and the merge reader accepts documents from schema 3 through 10.
- 10.0.0: The first run of the new check found a real drift: --rules-json printed a document without the generated field its schema requires. It now carries the date of the catalogue it describes.
- 10.0.0: test/contract-freeze.js covers the green check, the fixture set with no gap, the upgrade of every old document, that a document breaking its schema is caught, and the JSON form.
- 10.0.1: The slopcheck workflow no longer scans the repository root. This repository ships fixtures that are broken on purpose, so a scan of . blocks by design and could never be green; the job now scans fixtures/clean with --offline, so a red build means the tool changed rather than that the registry had a bad minute. self-test.yml keeps proving the failing cases, each with its own assertion.
- 10.0.1: test/workflows.js holds the workflows to that standard: every output the action declares is written by a step that runs, the workflow that must pass is pointed at a project that passes offline, the self-test still proves both a pass and a block with the count it asserts, and every workflow has a trigger and something to run.
- 10.0.1: test/action.js runs every step of the composite action in order, not just the first, and checks that the report step succeeds after a failed scan.
- 10.0.1: test/format-vscode.js gives each run its own copy of the cache, asserts the same run id before and after, and prints both documents when the counts disagree, so the next environment-dependent failure says what diverged instead of leaving a mystery.
- 10.1.0: A blocked name with no candidate at all now says so in the plan instead of being dropped from it.

## 11.x (2026-12-31)

The major itself:

- slopwright resolve [path]. From the manifest alone, whether every range has a published version that satisfies it. It reads the same scan check reads, so the two commands cannot disagree about a version, and it writes a schema-pinned document (schema/resolve.schema.json) with one reason per range: satisfied, failed with the spec that caused it, or not checked. Exit 0 when every range resolves, 1 when one cannot, 2 when one was never checked.
- The proof this block asked for is a test: across the nine corpus projects, every resolve failure is a name check also blocks, and a version a project's own lock contains is never reported as a failure.

10 release(s) in this major: 11.0.0, 11.1.0, 11.2.0, 11.3.0, 11.4.0, 11.5.0, 11.6.0, 11.7.0, 11.8.0, 11.9.0.

## 12.x (2026-12-31)

The major itself:

- slopwright ecosystems prints every ecosystem with the registry that answers, the files the reader understands, whether --fix can write there, the corpus project that proves the reader and one honest note. --json returns the same matrix as data.
- docs/ECOSYSTEMS.md carries the same table, generated from src/ecosystems.js by scripts/ecosystems.js.
- The proof this block asked for is two tests: the matrix, the docs page, the endpoints, the corpus projects and the fixtures must agree or the suite fails, and one run over every corpus project must name the ecosystem on every finding. That run covers all sixteen: cargo, cocoapods, conda, cran, go, hackage, hex, julia, maven, npm, nuget, packagist, pub, pypi, rubygems, swift.

10 release(s) in this major: 12.0.0, 12.1.0, 12.2.0, 12.3.0, 12.4.0, 12.5.0, 12.6.0, 12.7.0, 12.8.0, 12.9.0.

## 13.x (2026-12-31)

The major itself:

- slopwright explain --family <name>: every fact this tool holds about a name on one page - the registry's answer and which surface gave it, the verdict and the rule behind it, the family of names one edit away, the nearest popular names, and what the recorded snapshot remembers. --json gives the document the page is rendered from.
- Every claim names its field. A page line carries the path it was read from (popular.weekly, recorded.maintainers), and the value is read from the document at render time, so a claim with no field behind it prints (not recorded) rather than a stale sentence.
- Twenty golden pages checked in at test/fixtures/pages/: the corpus's most-depended names, topped up with the fixtures' most-depended names because the corpus itself names fifteen distinct packages. test/family.js re-renders each page, compares it to the checked-in one, and checks every claim against the field it names.

10 release(s) in this major: 13.0.0, 13.1.0, 13.2.0, 13.3.0, 13.4.0, 13.5.0, 13.6.0, 13.7.0, 13.8.0, 13.9.0.

## 14.x (2026-12-31)

The major itself:

- slopwright policy bundle <policy> --out <dir> [--with <file>...]: a policy, its baselines, its keys and a signature if it has one, as one directory with a manifest.json naming every file, its role, its size and its SHA-256.
- --policy-bundle <dir> applies the whole thing with one flag, and the bundle is verified against its manifest before a single setting is read. A file that changed since the bundle was made is refused, by name: slopwright.policy.json has changed since the bundle was made.
- No manifest is a refusal, not a half-read policy, and a bundle version this tool does not know is refused the same way a policy version is.

10 release(s) in this major: 14.0.0, 14.1.0, 14.2.0, 14.3.0, 14.3.1, 14.3.2, 14.4.0, 14.5.0, 14.6.0, 14.7.0.

Changes to behaviour, oldest first:

- 14.4.0: --summary leads with the counts and the blocked names, then puts every other name behind one collapsed <details> block. A two-hundred-row table on a pull request is a table nobody reads, and the names somebody has to fix were somewhere in the middle of it.
- 14.4.0: A clean tree still collapses its names, so the first screen stays two lines and a count; a tree with nothing blocked has no blocked section at all.
- 14.4.0: test/summary-markdown.js renders a fixture of two hundred findings and checks the first screen, the block, and that no blocked name is repeated inside it.

## 15.x (2026-12-31)

The major itself:

- Any mix of formats merged. Each input is read by its content rather than its name: a slopwright JSON report, a SARIF document, a GitLab Code Quality report or a JUnit XML document. Every source is normalised into the same finding shape, and the merge says which format each file was read as.
- Every surface written from the merged answer: --json, --html, --sarif, --junit, --junit-rules, --gitlab and --summary, using the writers the scan uses rather than a second set that could drift.
- Findings are deduplicated across roots and the worst verdict is the one that survives, which is what a matrix of six jobs needs to say.

11 release(s) in this major: 15.0.0, 15.1.0, 15.1.3, 15.2.0, 15.3.0, 15.4.0, 15.5.0, 15.6.0, 15.7.0, 15.8.0, 15.9.0.

## 16.x (2026-12-31)

The major itself:

- test/scale-proof.js: a generated 100,000-name lockfile, scanned offline with the report streamed, inside the time budget and the memory budget, with every name accounted for. Measured at 16.0.0: 71-93 s, 270-338 bytes per name, 0.3 MB in one window. The guard fails on the time, the memory or the count.
- docs/PERFORMANCE.md records the case, with the command to repeat it and the three things that make it fit: the windowed scan, the streamed report, and the manifest record refusing to carry a file whose extraction is over 4 MB.

14 release(s) in this major: 16.0.0, 16.0.1, 16.1.0, 16.2.0, 16.2.1, 16.2.2, 16.3.0, 16.3.1, 16.4.0, 16.5.0, 16.6.0, 16.7.0, 16.8.0, 16.9.0.

Changes to behaviour, oldest first:

- 16.3.0: A compound is never blocked as a typosquat. Two names joined and not on the registry still block, because the install fails either way, but the finding now names the join and suggests nothing. A compound that is on the registry is a warn at most: it is its own package, with its own audience, and chalkjs is the case that used to block.
- 16.3.0: --fix refuses a segmented name and says why: there is no single name it should have been, so the refusal is not "nothing was close enough".
- 16.3.0: A letter typed twice is a keystroke and not a word, so requestss stays a typo of requests, and lodashdebounce stays a correction to lodash.debounce, which is the name it is written without the dot.
- 16.4.0: test/confusables.js audits the data rather than trusting it: every block resolves to a citation with a version, a URL and the dates it was read, no letter is claimed by two scripts, every target is one lowercase ASCII letter, every script has a name that fires the rule, and the forms NFKC already folds are not duplicated by hand.
- 16.4.0: Nothing about a verdict changed: the same letters map to the same ASCII, and the audience line that keeps a real package safe is untouched.
- 16.5.0: The note never changes a verdict. A plural typosquat such as chalks still blocks as a near name with chalk as the suggestion, a name that is not on the registry still blocks, and a clean name stays clean; the note is added beside the answer, never instead of it.
- 16.5.0: related-name cannot become a finding: it carries severity ok, so it never counts against a project in the false-positive check and a policy can still name it.
- 16.5.0: check --json gains an optional note field per package, and the schema carries it.
- 16.6.0: nearest takes the resolved set as an optional last argument, and the scan builds one set per ecosystem from the queue it is already holding, so this costs one pass over the names the scan had in hand and no extra request.
- 16.7.0: Every typo finding names three facts: the package it matched, the number of edits, and the layout those edits were measured on. one keystroke from chalk (90.0M downloads/week); 1 edit on the qwerty layout can be checked by a reader without the docs; "one keystroke" alone could not. The layout named is the one the config declares, so a project that sets a different keyboard reads the layout it actually uses.
- 16.7.0: Applies to near-name, near-name-two-edits and the suggestion half of not-on-registry, in npm and PyPI, and therefore to every surface that prints a reason: the table, --json, SARIF, the HTML page and explain.

## 17.x (2026-12-31)

The major itself:

- fixtures/corpus-budget.json: the table every finding on a real name has to appear in, with a written justification - the name, the registry, the rule, and a sentence a reviewer can argue with. It is empty today because nothing fires, and empty is a measurement: the check is the same whether the table holds none or fifty.
- test/corpus-budget.js fails when a rule fires on a real name with no entry, and fails when an entry outlives the finding it justifies, so the table cannot become a list of excuses. Its teeth are tested by injecting a noisy rule and watching the budget refuse it until it is written down.

11 release(s) in this major: 17.0.0, 17.1.0, 17.2.0, 17.3.0, 17.4.0, 17.5.0, 17.6.0, 17.7.0, 17.7.1, 17.8.0, 17.9.0.

Changes to behaviour, oldest first:

- 17.4.0: --diff now has two meanings and they are kept apart: on its own it still narrows the scan to the names a commit added, and with --fix --dry-run it asks for the patch. A ref given with --fix is refused with a sentence rather than guessed at.
- 17.4.0: A path outside the working directory is named by its base in the patch header, so a patch made against a project elsewhere still applies with patch -p1 from that project.
- 17.5.0: A warning never carries a fix it did not prove: data.fix appears only on a block with a candidate, which the suite checks per severity.
- 17.7.0: A commit that touches only manifests is checked as those files. The pre-commit hook already ran check . --staged; it now runs check <the staged manifests> --ci when the commit carries no source file, so the tree around the commit is never walked. A hook that takes four seconds is a hook people remove, and the commit already knows which files it changed.
- 17.7.0: A commit that touches a source file still gets the whole staged scan, because an import is a name too and the fast path only knows manifests. A commit that touches neither exits before the tool is loaded at all.
- 17.7.0: The manifest list the hook matches is the one the scanner reads: npm, PyPI, Cargo, Go, Ruby, Composer, Maven and Gradle, not the two shapes it had before.

## 18.x (2026-12-31)

The major itself:

- The plan document carries what makes it applicable elsewhere: a planVersion, a checksum over the plan and the tree it was built from, and the sha256 of every file it read. --fix --json writes it, unchanged in shape apart from those fields.
- slopwright fix --apply-plan <file> applies it: the checksum is verified, every file is compared with the state the plan recorded, and the change is replayed - the plan carries the name, the ecosystem and the line, so nothing is judged a second time.
- A tree that has moved is refused by name (the tree has moved since the plan was made: package.json), a plan changed after it was made is refused by its checksum, and a planVersion this build does not read is refused as itself. Nothing is written in any of those cases.

10 release(s) in this major: 18.0.0, 18.1.0, 18.2.0, 18.3.0, 18.4.0, 18.5.0, 18.6.0, 18.7.0, 18.8.0, 18.9.0.

## 19.x (2026-12-31)

The major itself:

- slopwright audit-trail <dir> --on <date> reads a directory of scans, histories and policies, and reconstructs what was in force on that date: the newest scan recorded by then with its findings, the policy in force with the waivers that applied, and how many runs the history holds. Every part of the answer names the file it came from.
- A file with no date of its own is dated by its modification time and the answer says so, because a file time is a fact about this filesystem, not about when a decision was taken.
- A date before anything was recorded is refused with a reason rather than answered with an empty page.

10 release(s) in this major: 19.0.0, 19.1.0, 19.2.0, 19.3.0, 19.4.0, 19.5.0, 19.6.0, 19.7.0, 19.8.0, 19.9.0.

## 20.x (2026-12-31)

The major itself:

- Document schema 20. Schema 10 through 20 are one shape: the number moved to mark that the documents are not going to change again, not because the fields did. A document in that window reads as it is and says which number it came in as.
- check --json's sbom is gone, as 19.3.0 said it would be: the run manifest records every file a run wrote with its hash, which is what the field was trying to say.
- The compatibility matrix covers 3 through 20, generated from the fixtures and the reader, and says plainly which versions have a real document behind them and which are the declared window.

10 release(s) in this major: 20.0.0, 20.1.0, 20.2.0, 20.3.0, 20.4.0, 20.5.0, 20.6.0, 20.7.0, 20.8.0, 20.9.0.

Changes to behaviour, oldest first:

- 20.0.0: Document schema 20. Schema 10 through 20 are one shape: the number moved to mark that the documents are not going to change again, not because the fields did. A document in that window reads as it is and says which number it came in as.
- 20.0.0: check --json's sbom is gone, as 19.3.0 said it would be: the run manifest records every file a run wrote with its hash, which is what the field was trying to say.
- 20.0.0: The compatibility matrix covers 3 through 20, generated from the fixtures and the reader, and says plainly which versions have a real document behind them and which are the declared window.
- 20.3.0: Document schema 21. A finding carries cell, and the contract's own rule is that a new field means a new schema number before a strict consumer meets it. Schema 10 through 21 are still one shape apart from that field; the frozen claim of 20.0.0 was about the fields it had, and this is the first one to move it.

## 21.x (2026-12-31)

The major itself:

- --strict-coverage: exit 2 when a kind of file that holds names was there and was not read. A clean verdict over a tree whose README was skipped is the false comfort this flag exists to refuse; the message names the kinds and says what would read them.
- fixtures/whole-tree: one name in each of the eleven places a name can be asked for - a manifest, a requirements file, JavaScript, Python, a notebook, a Dockerfile, a workflow, a Makefile, a shell script, a devcontainer and a README - with every one found, each naming its file, and the ledger naming every kind it read.

11 release(s) in this major: 21.0.0, 21.1.0, 21.1.1, 21.2.0, 21.3.0, 21.4.0, 21.5.0, 21.6.0, 21.7.0, 21.8.0, 21.9.0.

Changes to behaviour, oldest first:

- 21.3.0: Schema 22: the add document carries allow - the acceptance that let a blocked name through, its file, its expiry, its reason and whether it still stands. A new field moves the number before a strict consumer meets it.
- 21.4.0: Schema 23 for the new field.
- 21.6.0: Schema 24 for the budget field.

## 22.x (2027-01-01)

The major itself:

- slopwright gate [path]: a tree path in, a verdict document out, three exit codes - 0 pass, 1 refuse, 2 cannot check. Everything the block built is behind it: the names the tree declares, the pins its lock records, the acceptances in .slopwright/allow, and the fix for every refusal in the shape an agent can act on.
- schema/gate.schema.json and docs/GATE.md: the protocol as a document and as prose, so a package manager, an editor or an agent can call it without knowing how it is made.
- test/gate.js proves the block the two ways it asked for: three real package managers wrapped (npm, pip and cargo each refuse a typo and never reach the package manager), and an agent-shaped consumer that reads the refusal document, applies the edit it names with no person in the loop, and re-runs to a pass.

10 release(s) in this major: 22.0.0, 22.1.0, 22.2.0, 22.3.0, 22.4.0, 22.5.0, 22.6.0, 22.7.0, 22.8.0, 22.9.0.

Changes to behaviour, oldest first:

- 22.1.0: Schema 25 for skippedPackages.
- 22.1.0: A range nobody can read now warns rather than passing quietly. A project that would rather fail on it can raise the rule with rules: { "unparsed-range": "block" }.
- 22.2.0: yanked-release and deprecated-version now name the nearest version that is still installable. The warning used to say only that the pin could not be installed; it now says which version to pin instead, taken from the list the registry publishes, never from the withdrawn release itself and never from a version that does not exist. Where the registry answer carries no version list - a name answered from the shipped popular list - the warning says that instead of guessing, which is the honest reading of what it knows.
- 22.2.0: The ecosystem travels with the call, so the suggestion is compared in that ecosystem's own ordering: a PyPI suggestion is ranked as PEP 440, a crates.io one as semver.
- 22.3.0: Schema 26 for runtimes.
- 22.3.0: The text report prints a runtime end of life: block when a floor is past its date.
- 22.4.0: policy lint and the policy sentence write the table out (default 7, shipped 14, dev 0, @my-org 0) rather than printing a number that is not the whole policy.
- 22.4.0: The summary line says "judged against the minimum age its policy sets" when there is more than one window to name.
- 22.4.0: schema/policy.schema.json accepts both shapes; the check document is unchanged, so the schema version does not move.
- 22.5.0: Schema 27 for suggestion.
- 22.5.0: The too-new reason carries the suggestion in the same sentence: "the latest version was published 2 day(s) ago, under the 7-day minimum, and 1.2.0 satisfies ^1.0.0 and is 40 days old".
- 22.6.0: Schema 28 for direction, downgrade and downgrades.
- 22.6.0: diff-lock still exits 0 on a downgrade: it is a review tool, and this version adds a fact and a sentence, not a gate. A gate over a lock bump is a different decision and is not taken here.
- 22.7.0: Schema 29 for the prerelease-only status.
- 22.7.0: semver.satisfiesPrerelease asks the comparators without npm's anchoring rule, which is how the tool can say "a prerelease would satisfy this" without ever resolving to one.
- 22.8.0: Schema 30 for drift and the occurrence version.
- 22.8.0: Drift is a fact, not a verdict: no rule id and no exit-code change. Block 13 puts rule ids on the hazards at 23.0.0, and drift is one of them.
- 22.9.0: --ledger with --json is refused with a sentence rather than one silently winning: the table is for a person, and the document already carries every column it prints.
- 22.9.0: The ledger is a view over the check document, not a second document. slopwright versions, the ledger as a schema-pinned document, is 23.0.0's job.

## 23.x (2027-01-02)

The major itself:

- slopwright versions [path]: the ledger for a tree as a schema-pinned document - one row per name with the asked range, the resolved version, the published date, the flags that apply and the rule, plus a summary of rows, drifted names, end-of-life runtimes and downgrades. Text mode prints the table --ledger prints; --json prints the document.
- The lock readers now record what a lock resolves a name to (lockedVersion), kept apart from the manifest's pin: the manifest is still the version that gets checked, and the lock is what a downgrade is measured against.
- test/versions.js: the document against its schema, the four columns on every row, and a fixture per hazard - drift, downgrade, end-of-life - each asserting its own rule id and sentence.

10 release(s) in this major: 23.0.0, 23.1.0, 23.2.0, 23.3.0, 23.4.0, 23.5.0, 23.6.0, 23.7.0, 23.8.0, 23.9.0.

Changes to behaviour, oldest first:

- 23.0.0: Three facts became findings, and that changes verdicts. A tree that was clean yesterday can warn today, which is what a major version is for: end-of-life-runtime (a runtime floor past the date its maintainers gave), drift (one package at more than one version in one tree) and downgrade (a lock resolving below what the manifest asks for) are rule ids now, each with its own sentence and each raisable to a block like any other rule. They only fire on a name that is otherwise clean: a bigger finding keeps its own rule.

## 24.x (2027-01-02)

The major itself:

- test/fleet-proof.js: block 14's proof, on the corpus arranged as five roots rather than on a hand-made fixture. Three checks, the three the block names: the merged verdict equals the worst root (computed from the same document, not assumed); removing the root that carries the merged verdict changes the verdict; and the index matches the run root for root, verdicts and counts.
- The five roots are chosen from the corpus at run time - the worst root plus four strictly better ones - so the proof keeps working when the corpus grows or a project's verdict changes.

10 release(s) in this major: 24.0.0, 24.1.0, 24.2.0, 24.3.0, 24.4.0, 24.5.0, 24.6.0, 24.7.0, 24.8.0, 24.9.0.

Changes to behaviour, oldest first:

- 24.1.0: The refusal sentence is the status's own: npm refused the credentials this run offered (HTTP 401) at <endpoint>, so nothing was checked - the registry asked for credentials and did not accept the ones it was given. The two suite fixtures that pinned the old wording (test/refused-feed.js, test/swift.js) pin the new one.
- 24.2.0: Every npm and PyPI lookup folds before it builds its URL and its cache key, including version, attestation, public-registry and download-count lookups, so two spellings of one name share one answer and one cache entry.
- 24.3.0: nearest() in src/distance.js measures the part of the name a person mistypes - the local name, the artifact, the trailing path - instead of the whole string including the scope, group or host. Namespaces compare without case, because NuGet ids are case-insensitive and npm scopes are lowercased by the registry.
- 24.3.0: A dot is not an identity: a dotted id and a plain name may still correct each other, because npm carries lodash.debounce as an ordinary name and somebody types lodashdebounce. test/segmentation.js keeps that case honest.
- 24.4.0: Registry.compareMirrors asks the first live alternate for the same name after the primary answer and keeps both answers when they differ. A mirror that already failed this run is not asked again, and an agreeing pair costs the comparison and nothing else.
- 24.4.0: The comparison rides on the answer through normalise, which used to rebuild the answer from status and body and would have dropped it.
- 24.6.0: Limiter.decline() counts the retries a spent budget never sent. Those requests are a cost of the throttle, and they were invisible: only the refusals that came back were counted.
- 24.7.0: The 401 sentence names the feed's endpoint and says nothing about the credential's value: npm refused the credentials this run offered (HTTP 401) at <endpoint>, so nothing was checked. That wording arrived in 24.1.0; this version is the test that keeps it true for every format rather than only the one that was looked at.
- 24.8.0: src/registry.js derives DEFAULT_ENDPOINTS and ECOSYSTEM_ENDPOINTS from the data file instead of carrying its own copy. A reader that appends a path - a version, /owners, -/npm/v1/keys - still appends to the base, so the suffix stays where the request is built.
- 24.9.0: The offline path carries the row's age with the answer, and the judge adds the sentence. A shipped record is no longer presented as today's fact.

## 25.x (2027-01-02)

The major itself:

- slopwright registry [ecosystem] [--name <name>]: asks each ecosystem's endpoint for a known name and prints the endpoint, the status, what was understood (found, not on this registry, or nothing when the registry did not answer about the name) and the sentence the tool would use. Exits 2 when any endpoint failed to answer about the name, 0 when every answer was an answer.
- test/registry-command.js: a stand-in answering 200, 404, 401, 429 and 500 in npm's shape, plus 200 in PyPI's and crates.io's, asserting the status, what was understood, the sentence, and the exit for each.
- test/registry-live.js: the same command against the real endpoints, gated behind SLOPWRIGHT_LIVE=1, recording the answers beside what was expected when SLOPWRIGHT_RECORD=1.

10 release(s) in this major: 25.0.0, 25.1.0, 25.2.0, 25.3.0, 25.4.0, 25.5.0, 25.6.0, 25.7.0, 25.8.0, 25.9.0.

Changes to behaviour, oldest first:

- 25.0.0: The command reads data/endpoints.json for what to ask and honours --registry for where to ask it, so a mirror or a stand-in is pointed at the same way here as for a scan.
- 25.3.0: The diff reads the status before the facts: a name that left the registry has no body left to compare, and the case where the facts are missing is exactly the case where the answer stopped existing. Without that, a 404 diffed against a packument produced nothing.
- 25.9.0: The archive's warm start uses the ecosystem's cap instead of a flat thirty days, so an answer that is fresh for crates.io is not treated as stale because it would be stale for npm.

## 26.x (2027-01-02)

The major itself:

- slopwright evidence [name] [--all] [--out <file>]: the history of a name, or of every name the archive holds, as text or as a self-contained page with no scripts and no external assets. A name the archive never held is exit 2 with its reason recorded.
- fixtures/evidence/week.jsonl and week.expected.json: a week of recorded answers for three names - one quiet, one publishing, one revoked - and the diffs those answers produce.
- test/evidence-page.js: the week replays to the checked-in expected file exactly; every claim on a page maps field by field to a row in the archive, including that a change line appears exactly where the archive changed; --all covers every name; the written page carries no script and no URL that is not a fact from the archive.

13 release(s) in this major: 26.0.0, 26.1.0, 26.2.0, 26.3.0, 26.4.0, 26.5.0, 26.6.0, 26.7.0, 26.7.1, 26.8.0, 26.9.0, 26.9.1, 26.9.2.

## 27.x (2027-01-03)

The major itself:

- slopwright triage [path] [--out <file>] [--json]: the scan as one document - the queue in its three columns with an owner on every finding, the decisions the run stands on, and the ledger behind them. triage.md beside the tree by default, or the JSON document with --json.
- Schema 40 with schema/triage.schema.json: the new document type is pinned like every other, so a reader can validate it and a change to it is a version.
- test/triage.js, which is block 17's proof: a fixture of forty findings across six files and two owners, compared byte for byte against the checked-in test/fixtures/triage-expected.json, then a second run after five fixes that shrinks the queue by exactly five with the decisions unchanged, the rendered page, and the schema validation.

1 release(s) in this major: 27.0.0.

## Checking a version against the specification

`slopwright conformance --binary <path>` runs the specification's cases against any
binary, and `docs/COMPATIBILITY.md` says which documents a release reads and writes.
