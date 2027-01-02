<p align="center"><a href="https://hemant-beginner.github.io/slopwright/"><img src="logo.svg" alt="Slopwright" width="440"></a></p>

<p align="center"><b>Catch the package name your AI made up, before the install runs.</b></p>

<p align="center">Node 18 or newer &middot; no dependencies &middot; sixteen registries &middot; a command and a GitHub Action</p>

<p align="center"><a href="https://hemant-beginner.github.io/slopwright/"><b>hemant-beginner.github.io/slopwright</b></a></p>

## Watch it work

[![Slopwright, in 60 seconds](docs/demo-thumbnail.png)](https://cdn.jsdelivr.net/gh/Hemant-beginner/slopwright@main/docs/demo.mp4)

Click the card to play the 60-second demo. GitHub does not play a video file
inside a README, so the card opens the film in the browser, where it plays; the
same file is in the repository at [docs/demo.mp4](docs/demo.mp4).

## What it does

An AI coding agent writes `import { chunk } from "lodahs"`. The name looks right.
`npm install` succeeds, because someone registered that name years ago and npm
emptied it. The app dies at 2am with `Cannot find module 'lodahs'`, and the
package is sitting in `node_modules` the whole time.

Slopwright reads a project, pulls out every package name it asks for, checks each
one against its registry, and blocks the ones that do not exist, sit one keystroke
from a popular package, or were published last week by a brand new account. It
reads sixteen: npm, PyPI, crates.io, the Go module proxy, rubygems.org, packagist,
Maven Central, nuget.org, pub.dev, hex.pm, the Swift package index, CocoaPods,
Hackage, the Julia General registry, conda-forge and CRAN. It runs as a command
and as a GitHub Action.

Every finding is a card, not a sentence: the file and the line, the package that
does exist under that name and when it was published, its weekly downloads,
whether a registry has it on hold, and the nearest real name by edit distance.

```
$ node bin/slopwright.js check demo-app

  BLOCK  github.com/gin-gonic/ginn  go     no such module on the Go module proxy
         demo-app/go.mod:7
  BLOCK  lodahs                     npm    name is held by npm security - one keystroke from lodash
         demo-app/index.js:4  demo-app/package.json:13
  BLOCK  reqeusts                   pypi   not on PyPI - did you mean requests? (1 edit on the qwerty layout)
         demo-app/report.py:4  demo-app/requirements.txt:2
  BLOCK  serfe                      cargo  not on crates.io - did you mean serde?
         demo-app/Cargo.toml:8
  ok     express                    npm    well known package, ^4.19.2 satisfied by 4.22.3
         demo-app/index.js:3  demo-app/package.json:12
  ok     github.com/gin-gonic/gin   go     module exists, 29 tagged version(s), v1.9.1 published
         demo-app/go.mod:6
  ok     requests                   pypi   well known package, version 2.31.0 published
         demo-app/requirements.txt:1
  ok     serde                      cargo  well known crate, 1.0 satisfied by 1.0.230 [serde is serde_core without its 'core': the same name, not a different word]
         demo-app/Cargo.toml:7

  4 blocked  ·  0 warned  ·  4 ok  ·  0 unchecked
  do not install until these are fixed
```

`--fix` rewrites the names it can prove, and never guesses: `lodahs` becomes
`lodash`, not a deleted import and a broken build.

What this promises, and what it does not, is in
[docs/STABLE.md](docs/STABLE.md). The details are below. The short versions:
[docs/RULES.md](docs/RULES.md) for every rule and what it means,
[docs/ACTION.md](docs/ACTION.md) for the GitHub Action, `schema/` for the JSON
contract, [docs/DEMO.md](docs/DEMO.md) for the ninety-second demo,
[docs/PUBLISH.md](docs/PUBLISH.md) for the steps that need your accounts, and
`PROMPTS.md` for changes worth asking a coding agent for.

## Quick start

Node 18 or newer is the only requirement: no dependencies to install, nothing to
build.

```bash
git clone https://github.com/Hemant-beginner/slopwright.git
cd slopwright
node bin/slopwright.js check demo-app
```

`demo-app/` is a small project that installs cleanly and then dies at runtime. The
run prints the four blocked names above and ends with:

```
  4 blocked  ·  0 warned  ·  4 ok  ·  0 unchecked
  do not install until these are fixed
```

Point it at your own project instead:

```bash
node bin/slopwright.js check .
```

Exit 0 means every name is real. Exit 1 means something is blocked. Exit 2 means
the scan could not finish, and a build should read that as "not verified", never
as clean.

## Install

**From a clone.** Nothing to build and nothing to fetch:

```bash
git clone https://github.com/Hemant-beginner/slopwright.git
cd slopwright
node bin/slopwright.js check .
```

**As a global command**, so it is `slopwright` on the path:

```bash
git clone https://github.com/Hemant-beginner/slopwright.git
cd slopwright
npm install -g .
slopwright check .
```

**Straight from this repository**, with no clone and no install:

```bash
npx github:Hemant-beginner/slopwright check .
```

**As a GitHub Action**, one step before the install step:

```yaml
- uses: actions/checkout@v4
- uses: Hemant-beginner/slopwright@v18.2.0
  with:
    fail-on: block          # or warn
```

Inputs, outputs, annotations and what is untested are in
[docs/ACTION.md](docs/ACTION.md).

## Screenshots

The terminal table is the default. The same scan can be written as one
self-contained HTML page, with a row per name and a card per file:

```bash
node bin/slopwright.js check . --html slopwright-report.html
```

![The check summary: four blocked names and four ok, each with its file and line](docs/report-summary.png)

![The same run, blocked by file](docs/report-by-file.png)

## What it does not do

- It does not read package source code. A real package that turns malicious is
  invisible to this tool.
- PyPI publishes no download counts, so its near-name rule needs a thin package
  (under five files, no project links) before it blocks; otherwise it warns.
- Scoped npm names (`@scope/name`) are checked, but npm's bulk downloads endpoint
  does not cover them, so they fall back to the warning path.
- `--fix` only touches names it has a suggestion for. It never guesses.

## Reference

Everything below is the long version: every command and flag, the rules, the
policy file, the reports, the Action, the tests, and the layout.

## Commands

| Command | What it does | Exit |
| --- | --- | --- |
| `slopwright check [path]` | scan a folder (default `.`) and print a table | 0 clean, 1 blocked, 2 incomplete |
| `slopwright check . --fix` | rewrite blocked names to the package they probably meant, then re-scan | 0 when everything is fixed |
| `slopwright check . --fix --dry-run` | show every change and write nothing | 1 while anything is blocked |
| `slopwright check . --changed` | only the files changed since a git ref (default `HEAD`) | 0 when nothing changed |
| `slopwright check . --baseline file.json` | accept the names already listed, fail only on new ones | 0 when nothing new is blocked |
| `slopwright guard -- npm install` | scan first; run the command only if the scan is clean | the command's own exit code |
| `slopwright guard -- pip install -r backend/requirements.txt` | scan the folder the command names, not wherever you are standing | the command's own exit code |
| `slopwright explain <name>` | show the evidence for one name: facts, nearest names, the rule that decided | 0 ok, 1 blocked, 2 unknown |
| `slopwright init` | write a commented `.slopwrightrc.json` here | 0, or 2 if one exists |
| `slopwright hook install` | add a git pre-commit check to this repository | 0, 2 if a hook already exists |
| `slopwright hook remove` | take the slopwright block out again | 0, 2 if it was not ours |
| `slopwright update-db [names]` | refresh the offline snapshot from the registries | 0, 2 if some could not be refreshed |
| `slopwright --version`, `--help` | | 0 |

Flags: `--json`, `--json-file <path>`, `--summary` (markdown table), `--sarif
[file]`, `--html <file>` (self-contained report), `--github-annotations`,
`--offline`, `--refresh`, `--cache <path>`, `--fail-on warn`, `--max-lock <n>`,
`--ci` (no colour), `--no-config`, `--dry-run` (with `--fix`),
`--changed [ref]`, `--baseline <file>`, `--save-baseline <file>`,
`--registry npm|pypi` (for `explain`).

Exit code 2 means the scan itself did not finish: a bad path, or names that could
not be checked because the cache was cold and `--offline` was set, or a registry
refused the request. A build should treat 2 as "not verified", never as "clean".

`guard` is the honest version of "blocks the install": when a name is blocked the
command never runs. Slopwright does not patch npm itself.

`guard` reads the command for the manifest it is about to install, so
`pip install -r backend/requirements.txt` scans `backend`, not the current
folder, and prints which folder it read. With several `-r` files it scans each
one and stops at the first that is not clean. With none, it scans where the
command runs.

## Read one rule out loud

```bash
slopwright --explain-rule near-name
```

```
  near-name
    The name sits one edit from a popular package, and the name itself has no
    audience of its own. That is the shape of a typosquat.

  what it looks like
    expresss (npm) -> BLOCK
    One edit from express, and it has no audience of its own.
```

Every rule has one worked example in `data/examples.json`. The table in
`docs/RULES.md` is generated from it (`npm run docs:rules`) and the test suite
fails if the two drift apart, so a new rule cannot ship undocumented.

## Explain one name

`slopwright explain lodahs` prints everything the tool knows about one name, and
the rule that decided it. It is the answer to "why did you block my package".

```
slopwright  explain  lodahs

  verdict   BLOCK    name is held by npm security - one keystroke from lodash

  registry facts
    on npm           yes, latest 0.0.1-security
    description      security holding package
    first published  2019-11-25, 2,595 days ago
    maintainers      adam_baldwin
    downloads        9.1k/week (week ending 2026-12-28)

  nearest popular names
    lodash           1 edit   190.6M/week

  why this verdict
    npm has taken this name over and serves an empty placeholder from it...
```

`--json` returns the same card as data. `explain` and `check` use the same rules,
and a test fails if they ever disagree.

`--range` answers the version question with the evidence behind it:

```bash
slopwright explain react --range "^20.0.0"
```

```
  the range ^20.0.0
    nothing published satisfies it  (newest is 19.3.1, 3053 versions compared)
```

`--registry pypi` reads the range with PEP 440 instead of npm's rules. A shape
the tool does not read says so: "not checked: this tool does not read that
shape".

## More than one folder in one run

A monorepo, or a set of folders you want to check together:

```bash
slopwright check packages/api packages/web services/worker
```

Each root is scanned on its own, with its own config and its own section, and the
run ends with one summary and one exit code - the worst of the sections. `--json`
carries `roots: [...]` with the packages of each, plus the combined `summary`. One
root behaves exactly as it always did, with no section header.

## Adopting it on a project that already has problems

A repository with an old typo in it should not have to fix everything on day one.

```bash
slopwright check . --save-baseline slopwright-baseline.json   # what is wrong today
slopwright check . --baseline slopwright-baseline.json        # from now on
```

The names in the baseline are still printed, marked `ACCEPT`, and still counted
in a line of their own. They stop failing the build. Anything new fails it, and
a baseline file that cannot be read is an error rather than a silent pass. The
file is plain JSON and belongs in the repository, so the decision is reviewable.

## Packages in the lock that nothing asks for

A lockfile should hold exactly what the tree needs. A package in it that nothing
declares was put there by something other than a dependency:

```bash
slopwright audit
```

```
  package-lock.json: 2 package(s), 1 asked for by the manifest

  ORPHAN  lodahs@0.0.1-security
          package-lock.json:18  https://registry.npmjs.org/lodahs/-/lodahs-0.0.1-security.tgz
```

Exit 0 when every entry is reachable from something the manifest asks for, 1 when
one is not, 2 when there is no lockfile to read. `--json` carries the same facts
and is validated against `schema/audit.schema.json`. A transitive package is not
an orphan: something does ask for it, and `check` already asks whether that name
is real.

## Java and Gradle

`pom.xml`, `build.gradle`, `build.gradle.kts` and `gradle/libs.versions.toml` are
read. A Gradle coordinate is read in Groovy's quoted form, Groovy's map form and
Kotlin's call form; `testImplementation` and friends are marked dev, and a
coordinate with a variable in the group or artifact is not guessed at.

## .NET

`*.csproj`, `*.fsproj`, `*.vbproj`, `packages.config` and
`Directory.Packages.props` and `packages.lock.json` are read. A `PackageReference`
version is read as an attribute or as a child element; `PrivateAssets="all"` is
marked dev. The lock file is the resolved graph: every direct and transitive entry
is checked by name, and a local `Project` entry is not a package. A lock's resolved
version is not treated as a pin, because it came from the registry by definition. Central
package management is understood: a reference with no version in the project file
and the same id in `Directory.Packages.props` is one package. NuGet ids are
case-insensitive, so the popular list and the registry are both matched
lowercased. A version that is a property (`$(Version)`) is not claimed. A pinned
version is checked against the registry's version list, and one the registry does
not publish is a block: the name is real and the install still cannot resolve.

A pom: `dependencies`, the `parent` coordinate (a made-up parent breaks
the build before any dependency resolves), and `dependencyManagement`. A dependency
in the `system` scope is a jar on the machine, not an artifact, so it is not
checked; `test` and `provided` scopes are marked as dev. Names are
`groupId:artifactId`, checked against Maven Central's metadata document - the
repository itself, not the search index, which is a second service that can be
down while the repository is fine.

## Ruby

`Gemfile`, `Gemfile.lock` and `*.gemspec` are read, and the names are checked
against rubygems.org. A gem with `path:` or `git:` is not on rubygems.org by
design, so it is not checked and not reported. `vendor/` is skipped like every
other dependency folder.

```bash
slopwright check .          # a mixed repository is one run
```

A gem one keystroke from a popular one with almost no downloads blocks; a gem
that does not exist blocks and names the gem it probably meant.

Ruby's pessimistic operator is translated for the two shapes a Gemfile writes
(`~> 7.1.0` is `>= 7.1.0 < 7.2.0`, `~> 7.1` is `>= 7.1 < 8.0`), and anything else -
a prerelease, a wildcard, a word - is reported as not checked rather than guessed
at. `--fix` repairs a gem range in Ruby's own shape (`~> 99.0` becomes `~> 7.2.1`).

## PHP

`composer.json` and `composer.lock` are read, and the `vendor/package` names are
checked against packagist.org. A platform requirement - `php`, `ext-*`, `lib-*`,
`composer-*` - is not a package on packagist, so it is not checked; the match is on
the whole name, because `phpunit/phpunit` starts with `php` and is a package.

A package that does not exist blocks and names the package it probably meant; one
keystroke from a popular package warns. Composer ranges are semver, so they are
checked against packagist's version list, and `--fix` repairs one in the shape
composer writes (`^99.0` becomes `^11.30.0`).

## The false-positive check

```bash
slopwright corpus
```

Scans the real projects shipped with the tool - a Next.js app, a Django app, a Rust
CLI, a Go service, a Rails app, a Laravel app, a Symfony skeleton, Spring PetClinic and
an ASP.NET Core API, so all eight ecosystems - and reports any block or warning as a
false positive, because every name in them is real. Names it could not judge offline are counted apart:
the command proves the reader, not the registry. It exits 1 on a finding, 0
otherwise, and runs with a cold cache because it does not need one.

## A scheduled run

```bash
slopwright monitor . --history .slopwright-history.jsonl --quiet
```

`monitor` is the run a scheduler makes. It scans, records itself in the history, and
exits 0 when the only findings are the ones already recorded, 1 when a finding was not
there last time, and 2 when something could not be checked. The first run records what
it finds and passes, so a job does not fail on its first night for findings it
inherited. `--quiet` prints nothing when there is nothing new, which is what a cron job
wants; the exit code is the answer.

## Two scans, side by side

```bash
slopwright check . --json-file before.json     # ... a dependency bump or a policy change
slopwright check . --json-file after.json
slopwright scan-diff before.json after.json
```

Three lists: the findings that appeared, the ones that went away, and the ones whose
verdict or reason moved (with both reasons printed). A name that was clean and is still
clean is in none of them. `--json` emits `schema/scan-diff.schema.json`. It is a review,
not a gate: exit 0 with a diff, exit 2 when a file cannot be read or is not a report.

## What changed since last time

```bash
slopwright check . --history .slopwright-history.jsonl
```

Each run appends one JSON line (date, version, root, the four counts) and prints what
moved: `3 blocked (+1), 0 warned (-2) since the last recorded run`. `check --json`
carries the entry, the previous entry, the delta and that sentence. A history file that
cannot be read, or that has a line which is not a history entry, stops the run with exit
2 rather than being quietly replaced: a history nobody can read is not a history.

## The bill of materials

```bash
slopwright check . --sbom sbom.json
```

The same scan that judges the names writes a CycloneDX 1.5 inventory: one component per
package, its purl per ecosystem (`pkg:npm/%40acme/ui@1.0.0`,
`pkg:maven/org.springframework/spring-core@6.1.0`), its version when a manifest states
one, and the file that declared it as a property. A blocked name is in the inventory
too, marked with its verdict: a bill of materials is not a verdict, and a team wants to
see what is installed as well as what is wrong. An SBOM nobody could write is exit 2
rather than a quiet success.

## Your own registry

```bash
slopwright check . --registry npm=https://npm.internal.example.com/
slopwright check . --registry pypi=https://pypi.internal.example.com/ --registry nuget=https://nuget.internal.example.com/v3-flatcontainer/
```

`--registry <ecosystem>=<url>` points one of the eight endpoints at a mirror or an
internal feed, and it repeats. The mirror is asked for everything that ecosystem
needs, with the same reader and the same rules as the public registry, so the
verdicts mean the same thing. Answers are cached under the mirror they came from, so
a mirror's answer is never read back as the public registry's answer, or the other way
round. A setting that names an ecosystem this tool does not read, or a URL that is not
http(s), is refused with exit 2 before anything is asked.

A feed is a registry for some of the names rather than all of them:

```bash
slopwright check . --feed @acme=https://npm.internal.example.com/
slopwright check . --feed pypi:internal-pkg=https://pypi.internal.example.com/
```

An npm scope (`@acme`) or one package in one ecosystem (`pypi:internal-pkg`) is sent
to its own feed, and everything else still goes to the public registry or the mirror,
so a private scope does not blind the scan to the rest of the tree. Each feed's answers
are cached under that feed.

A private feed that wants a token gets one from a file or the environment:

```bash
slopwright check . --registry npm=https://npm.internal/ --registry-token-file ~/.slopwright-tokens.json
SLOPWRIGHT_NPM_TOKEN=... slopwright check . --registry npm=https://npm.internal/
```

The file is one JSON object of ecosystem to token (`{"npm": "...", "pypi": "..."}`).
A token is held in memory, turned into the header that ecosystem wants at request time
(npm a bearer header, NuGet its API key header, the others basic or bearer), and it is
never written to the config, the cache, a report or a log line. It is also only sent to
a private endpoint: a token meant for an internal mirror does not travel to the public
registry. A token file that cannot be read, or that names an ecosystem this tool does
not read, is exit 2 rather than a scan without the token.

`slopwright doctor` checks every configured mirror and feed as its own line: a feed that
answers passes, a feed that wants a token is a warning that names the environment
variable to set, and a feed nobody can reach is a fail, because a scan against it would
report every name as unchecked.

A feed that refuses says so in the finding: `npm refused (HTTP 401) at
https://npm.internal/`, with the endpoint in the evidence, and the name stays
`unknown` with exit 2. A name a private feed would not answer for is never reported
as clean.

## One gate before a merge

```bash
slopwright review
```

Check, audit and policy lint in one run, one verdict and one page. The exit code is the
worst of the three, with 2 outranking 1: "something could not be checked" is a worse answer
than "something is wrong", because the second is at least known. A repository with no lock
file has nothing to audit, so that section reads `n/a` and does not block; a policy that
will not load reads `UNKNOWN` and exits 2, never clean.

## While you are still editing

```bash
slopwright check --watch
```

One scan, then a scan whenever a manifest or lock file changes, with a 250 ms debounce so a
save that writes three files is one scan. Each rerun prints the time and the file that
started it. A change to a file the tool does not read starts nothing: a watcher that fires
on every save is a watcher people turn off. `--watch` with `--json` is a refusal, because a
watch loop prints one report per run and a JSON consumer would break on the second one.

## A scheduled run that remembers

```bash
slopwright monitor --state .slopwright-state.json
```

The monitor keeps the findings it has already reported, and the date it first saw each one.
The first run records what is there and passes, so a scheduler does not fail on its first
night for findings it inherited; after that only a finding that was not there last time
fails the run, and a finding that is no longer found is reported `GONE` and dropped from
the memory. A state file nobody can read is exit 2 before the scan, and is left untouched.
`--state` with `--history` is a refusal: one run keeps one memory.

## Two bills of materials from one scan

```bash
slopwright check --sbom sbom.cdx.json                        # CycloneDX 1.5
slopwright check --sbom sbom.spdx.json --sbom-format spdx    # SPDX 2.3
```

The same scan that judges the names writes the inventory, so the bill of materials and the
typo check cannot disagree about what is installed. CycloneDX is the default; SPDX 2.3
carries the same packages with their purls as external references and the verdict as the
package comment. A format this tool does not write is exit 2 and writes no file.

## A name in another alphabet

`lоdash` with a Cyrillic `о` renders as `lodash` and is a different package. The
`look-alike` rule folds fullwidth and confusable letters to the ASCII they read as, and
fires only when the result is a popular name and the name itself is not a package with an
audience of its own:

- Above 1,000 weekly downloads the name is a package, not a typo, and the rule leaves it
  alone. That line is held by a test, because a package with users is never a typo however
  it is spelled.
- Below it, an existing name blocks with its download count in the reason, a missing name
  blocks with "no package by this name exists", and a name nobody could check stays exit 2
  with the alphabet as the reason instead of "offline".

A pure ASCII name is untouched: the edit-distance rules still own those.

The table behind the rule is data, in `data/confusables.json`, and every block of it
cites the document it was read from: Unicode Technical Standard #39, Unicode Security
Mechanisms, version 18.0.0 (revision 34), 2026-08-27, Table 3. It covers Cyrillic, Greek,
the Latin letters outside ASCII, Armenian and Cherokee. Fullwidth forms and the
mathematical alphanumerics need no entry, because NFKC folds them before the table is
read, and the suite asserts that they are not duplicated by hand.

## A patch before a write

```bash
slopwright check . --fix --dry-run --diff
```

```
--- a/package.json
+++ b/package.json
@@ -2,7 +2,7 @@
   "dependencies": {
-    "lodahs": "^4.17.21"
+    "lodash": "^4.17.21"
```

A dry run that says "three files would change" is not reviewable. `--fix --dry-run --diff`
prints a unified patch instead: read it line by line, or pipe it to `patch -p1`. Nothing is
written, the exit code is 1 when there is something to fix and 0 when there is not, and the
patch is computed by the same code that writes the fix, so it cannot describe a change the
fix would not make. (`--diff <ref>` on its own still means "only the names this commit
added"; with `--fix` it means the patch, and a ref there is refused rather than guessed.)

## Why, in one screen

```bash
slopwright why lodahs
```

```
  verdict    block   not on npm - did you mean lodash? (1 edit on the qwerty layout)
  rule       not-on-registry  The registry has no package by this name. Either it is a typo, or it is a name an AI made up.
  evidence   on npm: no, this name is not on npm
  evidence   lodash, 190.6M downloads a week, 1 edit away
  fix        slopwright check --fix   (writes lodash)
```

`explain` prints everything the tool knows, which is right when you are reviewing a
finding. `why` prints the four things you need at the moment of the mistake: the verdict,
the rule, the evidence behind it, and the command that fixes it. Every line comes from a
field of `explain --json` for the same name, and a test holds the two together so they
cannot become different answers. `why --json` is the same projection as an object, and
the exit code is the verdict's: 1 blocked, 2 unknown, 0 otherwise.

## Findings on the line, not in a table

```bash
slopwright check --format vscode
```

```
fixtures/before/package.json:7:1: error: npm:lodahs - name is held by npm security - one keystroke from lodash (security-holding)
fixtures/before/src/app.js:2:1: error: npm:lodahs - name is held by npm security - one keystroke from lodash (security-holding)
```

One line per place a finding appears, in the shape an editor and a CI log already read:
`path:line:col: severity: message (rule) [fix: the name it would be]`. A blocked name is an `error`, a warning is a
`warning`, and a name nobody could check is `information` while the exit code still says 2.
A clean scan prints nothing. `--format text` is the default table, so nothing changes for
a script that does not ask.

An editor can show more than a line. `--format lsp` prints the same findings as
language-server diagnostics: a `file://` URI, a range, the severity LSP defines (1 error,
2 warning, 3 information), the rule as `code` with a `codeDescription` link to what that
rule means, and the fix in `data.fix` where the tool proved one.

## Which run was this?

Every `check --json` report carries a `run` record:

```json
"run": { "id": "c1448f37ceed30ce", "at": "2026-12-30T08:59:56.715Z", "root": "/work/app", "version": "9.0.0" }
```

`id` is derived from the findings, not from the clock or the path: two scans of the same
tree produce the same id on any machine, and a changed verdict, rule or baseline acceptance
produces a different one. So a merge, a scan-diff or a history entry can name a run without
trusting a timestamp. `report --merge` accepts documents from schema 3 through 9 and says
in `upgraded` which ones it had to fill a run record into.

## A page you can still read a month later

```bash
slopwright check --history .slopwright-history.jsonl     # records the run
slopwright history --html slopwright-history.html        # reads the record back
```

A scan with `--history` appends one line to that file: the date, the version, the counts
and the names of the findings. `slopwright history` reads the file and writes a page: every
run with its counts and the change since the run above, a bar per run, and the names that
appeared or went away between one run and the next. `history --json` is the same reading
as data. `--limit` bounds how many runs it covers (default 20).

Two refusals are deliberate. An empty or missing history is exit 2 and no page, because
an empty page reads as "nothing has ever gone wrong". A run whose entry recorded no names
says "no names recorded for this run" rather than "nothing changed": the difference
between the two is the whole point of keeping the record.

## One policy, many repositories

```bash
slopwright check --policy-file ../security/slopwright-policy.json
```

A policy file is the same shape as `.slopwrightrc.json`, read and validated the same
way, and it wins over a repository's own file for every key it sets. So a team
decides `failOn`, `rules`, `ignore`, `scopes` and `minAgeDays` once, and every scan
follows it; a repository still supplies whatever the policy leaves out. A config can
also name its policy with `"policyFile": "../security/slopwright-policy.json"`,
relative to itself. Flags still beat both, and a policy file cannot point at another
policy file, so what is in force is always one file you can read. `slopwright policy
lint --policy-file <file>` reads one on its own, before any repository uses it, and
checks it against `schema/policy.schema.json`.

`slopwright policy init` drafts that file from the repository it is run in, rather
than handing you a blank template:

```bash
slopwright policy init            # writes slopwright.policy.json
slopwright policy init --out ../security/slopwright-policy.json
```

It reads manifests only, no registry and no scan, and writes down what it found: the
ecosystems in the tree, and the scopes the project publishes, taken from the root
`package.json` and from every workspace package name. It sets `failOn`, `failOnUnknown`
and an empty `ignore` list, and it leaves out any key the repository's own
`.slopwrightrc.json` already sets, because a policy file wins over that file and would
otherwise silently replace a decision the repository made for itself. The file it writes
is validated against the policy schema before it exists, so a drafted policy always
lints clean. `--force` overwrites an existing file; without it, an existing file is a
refusal and exit 2.

A policy can name the registries too, so a repository needs no flags at all:

```json
{
  "failOn": "warn",
  "feeds": {
    "registry": { "npm": "https://npm.internal.example.com/" },
    "scopes": { "@acme": "https://npm.internal.example.com/" },
    "names": { "pypi:internal-pkg": "https://pypi.internal.example.com/" }
  }
}
```

A flag still beats the file for the same selector, because the flag is the narrower
statement about this run.

## What a lock bump changed

```bash
slopwright diff-lock before/package-lock.json after/package-lock.json
```

Two locks side by side say what an update did: which names arrived, which left, and
which versions moved. A move is flagged when the major changed, when a `0.x` minor
changed (a `0.x` release carries no promise), or when the version went backwards.
Every format the scanner reads is read here too - npm's lock, yarn, pnpm, Cargo,
poetry, composer, `Gemfile.lock` and NuGet's `packages.lock.json` - and the format is
recognised from the content as well as the name, so a copy called `lock-before.json`
still reads as the lock it is. An unreadable side is exit 2, never an empty diff.

## Who can publish it

A package's maintainers are the people who can publish its next release. When that
set is not the set recorded in the snapshot this tool ships, the name is a warning
(`maintainer-changed`) rather than a clean line, and the evidence names who was
added and who was removed. The comparison costs no request, because it is between
two snapshots of the same fact, and an offline scan compares the snapshot with
itself and reports nothing. A name the snapshot does not cover has no record to
compare, so it is left alone rather than guessed at. The count is in
`summary.maintainerChanges`.

## Provenance

```bash
slopwright check --provenance              # what proves this release, as evidence
slopwright check --require-provenance      # ...and a warning when nothing does
```

An npm release can publish an attestation: a signed statement of which repository
and which build produced the tarball. npm serves that from its own registry, so the
answer is evidence rather than something the package says about itself. `--provenance`
reports it per package (`attested`, `none`, `not-checked`), changes no verdict, and
counts each answer in `summary.provenance`. `--require-provenance` turns a release
with no attestation into a warning under the `unattested-release` rule, and a release
nobody could ask about into `unknown`, so an unchecked release never reads as proven.

Only npm publishes this today. In another ecosystem the answer is `not-supported`,
which is named rather than blamed: no mechanism is not a missing attestation.

## As a module

```js
const { scan, API_VERSION } = require('slopwright');

const result = await scan('packages/web', { offline: false, failOn: 'warn' });
if (result.exitCode !== 0) throw new Error('slopwright: ' + result.summary.blocked + ' blocked');
```

`require('slopwright')` gives a program the same scan the command line runs, without the
command line: it prints nothing, never touches `process.exitCode`, and returns one object:
`{ root, results, summary, filesScanned, ignored, skipped, cfg, exitCode }`. The options are
the flags by their own names (`offline`, `cache`, `failOn`, `ignoreDev`, `minAge`, `rules`,
`scopes`, `config`, `policyFile`, `registryMap`, `feeds`, `tokens`, `history`, `sbom`,
`provenance`). It also exports `extract`, `catalogue`, `RULES`, `VERSION` and
`API_VERSION`, which moves when this shape changes and not before. `test/module-api.js`
pins the exports and the returned object, so a change to the surface is a decision.

## The rules as data

```bash
slopwright check --rules-json > rules.json
```

Every rule this tool can report, with its sentence, the severity it carries unless a
policy says otherwise, and the ecosystems it can fire in. The same list ships as
`data/rules.json`, generated from `src/rules.js` by `scripts/rule-catalogue.js` and
validated against `schema/rules.schema.json`, so a policy written against the catalogue
is written against the list the scanner judges with. The command prints and returns: no
scan, no network, no project needed.

## The evidence for every finding

```bash
slopwright explain --all                 # a page per finding, with the reasoning
slopwright explain --all --markdown      # the same, as a table for a pull request
slopwright explain --all --json          # the same, as data
```

Each block carries the verdict, the rule and what that rule means, the evidence
the scan already gathered (registry, name state, latest version, downloads,
version count, the range), the age and policy when they applied, and every file
and line the name appears on. It scans once and reads what it found: a recorded
run explains identically with the network off.

## Dev dependencies

They are checked by default, because a dev dependency is installed on a
developer's machine and runs there. To leave them out:

```bash
slopwright check . --ignore-dev          # or "ignoreDev": true in the config
```

What was skipped is counted and printed - "5 dev dependency(ies) not checked" - so
a run that skipped something never reads as a run that checked everything. Marked
as dev today: npm `devDependencies`, composer `require-dev` and `packages-dev`, and
a gemspec's `add_development_dependency`. A gem inside a Gemfile `group` is not
marked yet, and is therefore always checked.

## Your own scopes

If your packages live in your own scope, say so once in `.slopwrightrc.json`:

```json
{ "scopes": ["@acme"] }
```

Names inside a declared scope are yours: never reported as a typo of someone
else's scope, never looked up on a registry that has never heard of them, and
counted out loud ("1 name(s) in your private scopes, not checked"). `@acme` and
`@acme/*` mean the same thing, and case never matters. Only that scope goes
quiet; a fake name next to it still blocks.

## Performance, measured

`slopwright benchmark` measures the same cases again on this machine and prints
them; `docs/PERFORMANCE.md` has the numbers, measured rather than claimed: 625 names
offline in 54 ms, this repository offline in 159 ms, this repository live in 2.6 s
of registry latency, and what each of those does and does not say about memory.

## A scan that never hangs

```bash
slopwright check . --timeout 120
```

A budget for the whole run. Once it is spent nothing new is asked, and every name
it did not reach is reported as unchecked - "not reached within the --timeout
budget, so nothing was checked" - so the run exits 2 rather than passing. Answers
already in the cache or in a recorded run are still used, because those cost
nothing.

## On a big tree

```bash
slopwright check . --jobs 16 --max-names 50000
```

`--jobs` is how many registry requests are in flight (default 8, 1 to 64): it
changes how long a scan takes, never what it finds. Names are checked a window at
a time (at least 200, `jobs` times a hundred), so the answers held at once are a
window's, not the whole tree's. `--max-names` is a ceiling on
how many names one run will hold (default 20000). A tree past it is refused with
exit 2 and nothing checked, because a scan that quietly checks a prefix of a
monorepo and calls it clean is worse than no scan. Raise the ceiling, or scan a
folder at a time.

## The cache, on purpose

```bash
slopwright cache                    # what is in it, and how old
slopwright cache prune              # drop what is past the 24h lifetime
slopwright cache expire 30          # drop anything older than 30 days
```

Inspect never writes. Prune and expire write only what they dropped, and a pinned
answer - a recorded one a test depends on - is never dropped. `--cache <path>`
works here too, and `--json` gives the counts as data.

## A job summary for GitHub Actions

```bash
slopwright check . --github-summary
```

Appends a markdown summary to `$GITHUB_STEP_SUMMARY`, or to a file you name. It
carries the table, the counts, and the lines a reader needs to know what was not
checked: unchecked names, private scopes skipped, names unchanged since an older
lock, names this diff did not add. A second scan in the same job appends its own
section. Asked for with nowhere to write it, the run exits 2 rather than showing
an empty summary that looks clean.

## How findings rank in code scanning

SARIF carries a `security-severity` score for every rule and every finding, so
GitHub ranks the alerts instead of listing them. The score follows the level the
finding actually got: an error is 8.0, a warning 5.0, a note 2.0. A project that
raises a rule to a block ranks it as one, and one that lowers it ranks it down.
Every rule the tool knows appears in the metadata, so a new rule cannot go quiet
because somebody forgot a list.

## In a CI that reads JUnit

```bash
slopwright check . --junit
```

Writes `slopwright-junit.xml`: one test case per finding per file, one suite per
root, the reason as the failure message, and the file and line in the case name.
A blocked or warned name is a failure; a name the registry could not answer is an
error, so "unchecked" never reads as clean. `--junit <file>` picks the name.

## Check the policy without scanning

```bash
slopwright policy lint --baseline slopwright-baseline.json
```

Reads the config, the ignores, the rule policy and the baseline, and judges them
without scanning a file or asking a registry: unknown keys, bad severities,
malformed entries, names listed twice, and decisions that have lapsed. Exit 0
reads clean, 1 has something to fix, 2 cannot be read at all. It belongs in CI
next to the scan, so a policy error is caught before it silences anything.

## Is this install current?

```bash
slopwright doctor
```

Nine lines: the version and node, the data files, the age of the bundled
snapshot, the config it read, the state of the cache, and whether each registry
answers. Then one sentence: "This install is current", "This install is stale"
with what is stale and how to fix it, or "This install is broken". Exit 0 is
current, 1 is stale, 2 is broken. `--json` gives the same checks as data.

## A hook that looks at the right thing

```bash
slopwright hook install              # pre-commit: the staged files
slopwright hook install --pre-push   # pre-push: the whole tree
slopwright hook remove [--pre-push]
```

The commit hook scans only the files staged for that commit, so it never fails a
commit for a file the person did not touch, and it only fires when the commit
touches a manifest or a source file. The push hook scans everything, because a
push is the last moment to notice. Each hook is its own file with its own marked
block, so removing one leaves the other exactly as it was.

`--staged` is the same filter on its own. Asked for with nothing staged, it exits
2: a scan that read nothing is not a pass.

## Silencing a name on purpose

```bash
slopwright ignore add npm:lodahs --reason "test fixture" --until 2026-12-31
```

Writes the entry into the nearest `.slopwrightrc.json`, keeping every comment in
it, and refuses to write one without `--reason`: a silence nobody can explain
later is a trap. A name already ignored is refused rather than written twice, and
a config that does not parse is reported and left alone.

## Several scans, one verdict

```bash
slopwright check packages/a --json-file a.json
slopwright check packages/b --json-file b.json
slopwright report --merge a.json b.json
```

One summary, one exit code, and a name found in two roots is one row that names
both. The exit code means what it means on a scan: 1 for a block (or a warn with
`--fail-on warn`), 2 when a name nobody could verify is in the mix. `--json` gives
the merged document, and `--html merged.html` writes the same answer as one page:
every source with its package count, every finding with its reason and the file and
line it came from, and one file with no assets and no network, so it can be attached
to an issue or opened from a download folder.

## What an unchecked name means

The default is that a name nobody could verify is an incomplete scan: exit 2, never
a pass. A CI that knows what it wants can say so:

```bash
slopwright check . --fail-on-unknown      # a failure, exit 1
slopwright check . --no-fail-on-unknown   # reported, exit 0
```

`"failOnUnknown": true` or `false` in `.slopwrightrc.json` does the same, and the
flag beats the file. Either way the name is reported: this changes what the exit
code means, not what the report says.

## Reviewing a pull request

```bash
slopwright check . --diff origin/main
```

Only the names that sit on a line this diff added are checked; everything that
was already there is counted ("3 name(s) not added by this diff, not re-checked").
It needs no lockfile, and it reads a new file as entirely added. A diff it cannot
compute - no repository, an unknown ref - exits 2 rather than scanning everything
and calling it a pass.

## A minimum age for the version in use

A release published yesterday has had no time to be read by anyone. Set a floor
in `.slopwrightrc.json` (or with `--min-age`):

```json
{ "minAgeDays": 7 }
```

Anything whose latest version went out more recently warns, with the age and the
floor in the line: "the latest version was published 2 day(s) ago, under the
7-day minimum". To make it a block, the rule policy says so:
`"rules": { "too-new": "block" }`. The run counts what the policy judged and what
it could not ("3 name(s) had no publish date, so the age policy could not judge
them"); when it could not judge a single name, the run exits 2, because a policy
nobody applied is not a pass.

## Reviewing a dependency bump

`--since-lock` checks only what the lock gained, so a pull request that bumps a
dependency is reviewed for what it added rather than re-checking the whole tree:

```bash
git show HEAD~1:package-lock.json > /tmp/old-lock.json
slopwright check . --since-lock /tmp/old-lock.json
```

Names that were already in the old lock are counted, not re-checked: "2 name(s)
unchanged since the older lock". A lock that cannot be read exits 2, because a
comparison against nothing is not a clean run.

## In CI, on only what changed

`slopwright check . --changed` scans the files this branch or working tree
touched, and nothing else: `git diff --name-only <ref>` plus anything untracked.
That is what a pull request job wants, because the rest of the tree was checked
when it landed.

```bash
slopwright check . --changed origin/main   # a pull request
slopwright check . --changed               # HEAD, the default
```

An unchanged tree prints `nothing changed since HEAD, nothing to check` and
exits 0. Outside a repository it exits 2 rather than pretending.

## Shipping your own offline answers

`slopwright update-db` asks the registries and writes the snapshot this install
carries. A team that has already scanned its estate has the answers already:

```bash
slopwright check . --cache .cache/slopwright.json      # a normal run, which fills the cache
slopwright update-db --from-cache --cache .cache/slopwright.json --out ./snapshot.json
SLOPWRIGHT_SNAPSHOT=./snapshot.json slopwright check . --offline
```

A cache entry that is not an answer (a refusal, a timeout) is left out and
counted: a refusal is a fact about a moment, not about a name. The report says
whether the answers came from the bundled snapshot or the one you supplied.

## More than one mirror

A team that runs two mirrors should not have to pick one and leave the other
idle. Give an ecosystem a list:

```bash
slopwright check . --registry npm=https://npm-a.internal/,https://npm-b.internal/
```

Names are sharded by a stable hash of the name, so each name always asks the
same mirror, and no name is asked of two. If a mirror stops answering, the name
that hit it is asked once more on the next mirror, and that mirror's share moves
for the rest of the run. The report says what is in force:

```
  mirrors: npm 2 mirrors, 1 down (its share moved)
```

## When a registry asks you to slow down

Spacing between requests is kept per host and it learns. A host that answers
429 has its spacing doubled, up to two seconds; a host that answers quickly gets
it back. The run prints what it settled on, so a slow scan names the registry
that is slow:

```
  request spacing: registry.npmjs.org 25ms (812 requests), feed.acme.internal 400ms (41 requests, 3 refused)
```

A private feed that is throttling does not slow the public registry down with it.

## Which keyboard the typo was made on

Two names the same number of edits apart are not equally likely. A substitution
between neighbouring keys is a finger slipping; a substitution across the keyboard
is a different word. The layouts ship as data (`qwerty`, `qwertz`, `azerty`,
`dvorak`), the measure weighs a neighbouring key at 0.4 of an edit and a
transposition at 0.6, and the suggestion you get is the one the keyboard makes more
likely. The layout is declared in `.slopwrightrc.json`:

```json
{ "keyboard": "qwerty" }
```

A layout this tool does not ship is a refusal rather than a silent fallback.

## A number that is remembered

`slopwright benchmark` measures this machine and prints the numbers. Printed
numbers are forgotten by the next commit, so they can be written down and
compared:

```bash
slopwright benchmark --save                      # slopwright-benchmark.json
slopwright benchmark --compare                   # exit 1 if a case got 20% slower
slopwright benchmark --compare --max-regression 10
```

A case the baseline never had is reported as new rather than as a regression, and
a case that got faster is reported and passes.

## A budget the tree cannot fit in

`--timeout` used to be discovered the hard way: the scan ran, spent the budget,
and reported the rest as unchecked. The rate a live answer takes is now measured
and kept beside the cache, and a tree that cannot be finished at that rate is
refused before the first request:

```
slopwright: refusing to start: 40 name(s) need the registry, about 5 s at 120 ms
each with 1 in flight (measured on this machine), and the budget is 1 s. Nothing was asked.
  Raise --timeout, raise --jobs, or scan a folder at a time.
```

A run that fits prints what it expects (`estimate: 40 name(s) to ask at 120 ms
each with 8 in flight is about 1 s, inside the 60 s budget`) so the number is
visible before the answer arrives. With nothing measured yet the estimate uses a
documented default and says it is a default.

## Finishing a scan the budget stopped

`--timeout` is a budget for the whole run, and a scan that spends it reports
what it never reached as unchecked. That is honest, but it used to mean the next
run started from the beginning. `--resume` continues instead:

```bash
slopwright check . --timeout 120            # 812 of 4,000 names judged
slopwright check . --timeout 120 --resume   # the other 3,188, and the same verdicts
```

The record of what was judged sits beside the cache in
`.slopwright-progress.json`, with the name, the pinned version and the spec that
were asked, so a changed range is asked again rather than answered from an old
record. A resumed run prints `resuming: 812 name(s) already judged, 3188 to go`,
and a run that finishes deletes the record: there is nothing left to continue.
A record from another tree is named and ignored rather than applied to this one.

## Fixing, safely

`--fix` rewrites a blocked name to the package it probably meant, then re-scans.
It prints every change it makes, with the line before and after:

```
$ slopwright check . --fix --dry-run

  would fix  index.js:4  lodahs -> lodash
           - const { chunk } = require('lodahs');
           + const { chunk } = require('lodash');
  would fix  requirements.txt:2  reqeusts -> requests
           - reqeusts==2.31.0
           + requests==2.31.0
  2 change(s) in 2 file(s), nothing written (--dry-run)
```

`--dry-run` shows that list and writes nothing. It is the one to run first on a
project you care about, and the one to put in front of a reviewer.

`--fix --json` turns the same work into a plan instead of a write, so a bot can
apply it and a reviewer can read it first:

```json
{
  "dryRun": true,
  "plan": [
    { "file": "package.json", "line": 5, "kind": "version",
      "from": "^20.0.0", "to": "^19.3.1",
      "before": "\"react\": \"^20.0.0\",", "after": "\"react\": \"^19.3.1\"," }
  ],
  "summary": { "changes": 1, "files": 1, "blocked": 1 }
}
```

`--json` never writes, even with `--fix`: it is the plan, and the schema is
`schema/fix.schema.json`.

## A report you can hand over

`slopwright check . --html report.html` writes one self-contained file: the
counts, the table, the file and line for every finding, and which config was
used. No scripts, no external assets, nothing fetched when it opens. It is the
version to attach to an issue or show someone who is not going to run a
terminal.

The page carries the evidence, not just the verdict: under each finding is the
range that was read and what it resolved to (`^20.0.0 → nothing published`,
`tag latest → 7.1.2`), and a finding a rule policy changed says `policy: warn`.
The footer counts the ranges checked, the ranges not checked and the findings the
policy turned off.

## Config

`.slopwrightrc.json` in the scanned folder, or in any folder above it. The
nearest one wins, and the header prints which file was used.

```json
// .slopwrightrc.json - comments are allowed
{
  "ignore": ["npm:canvas"],            // never report this name
  "ignorePaths": ["test/fixtures"],    // skip these folders
  "failOn": "warn",                    // block (default) or warn
  "offline": false,
  "cache": ".cache/slopwright.json"
}
```

`ignore` entries can be a bare name, which matches either registry, or
`npm:name` / `pypi:name` to be exact. Silenced names are counted, not hidden: a
run that ignored something says `2 name(s) ignored by config`, and `--json`
carries the list. An unknown key or a malformed file stops the run with exit 2
and names the problem, so a typo in the config cannot quietly do nothing. Flags
beat the file, and `--no-config` ignores it for one run.

`slopwright init` writes a commented starter.

### A silence with a date

An ignore can be a decision rather than a hole:

```json
{
  "ignore": [
    { "name": "npm:lodahs", "reason": "fixture, not a dependency", "until": "2026-12-31" }
  ]
}
```

When the date passes the ignore stops applying, the finding comes back, and it
says why it lapsed: "an ignore for this expired on 2026-12-31: fixture, not a
dependency". The run also counts them: "1 ignore(s) expired and no longer apply".
A bare name still works, and a malformed entry is refused when the config loads.

### What a rule means here

`rules` sets a severity per rule id, so a project can disagree with the defaults
without forking the tool:

```json
{
  "rules": {
    "new-and-thin": "warn",
    "near-name-two-edits": "off"
  }
}
```

`block` fails the run, `warn` reports it, `off` turns it off. A rule that is off
is still counted and reported - "1 finding(s) turned off by the rule policy" -
because a finding nobody can see is a finding nobody can revisit. An unknown rule
id or an unknown severity is refused at load time, exit 2, since a typo there
would silently change nothing.

## What it reads

| File | What is taken |
| --- | --- |
| `package.json` | dependencies, devDependencies, optionalDependencies, peerDependencies, `overrides`, and yarn's `resolutions`; an exact `4.17.21` is kept as a pin |
| `requirements*.txt`, `constraints*.txt` | one package per line; an exact `==x.y.z` is kept as a pin |
| `*.py` | `import x` / `from x import y`; the Python standard library is skipped |
| `*.js .mjs .cjs .jsx .ts .tsx` | `import ... from`, `export ... from`, `require()`, `import()`; Node built-ins are skipped |
| `package-lock.json`, `npm-shrinkwrap.json` | every installed name, v1 trees and v2/v3 `packages` maps |
| `yarn.lock` | the specifier lines, v1 and berry |
| `pnpm-lock.yaml` | the `packages` and `snapshots` entries |
| `pyproject.toml` | `[project] dependencies`, optional dependency arrays, `[tool.poetry.dependencies]` |
| `poetry.lock`, `uv.lock`, `Pipfile.lock`, `Cargo.lock`, `go.sum` | every locked name; a block that points at a folder or at git is the project's own code, so it is skipped |
| `Pipfile` | `[packages]` and `[dev-packages]` |
| `setup.cfg` | `install_requires` and every list in `[options.extras_require]` |
| `setup.py` | the quoted requirements in `install_requires`, `extras_require` and `tests_require`; read as text, never executed |
| `Cargo.toml` | `[dependencies]`, `[dev-dependencies]`, `[build-dependencies]`, `[workspace.dependencies]`, `[target.*.dependencies]`, table form, and `package =` renames; an exact `=x.y.z` is kept as a pin |
| `go.mod` | the `require` block and single-line `require`, including `// indirect`; `replace` directives, single and in a block; the standard library and the main module are skipped; a pinned `vX.Y.Z` is checked against the proxy |

`node_modules`, virtualenvs, build output and `.git` are skipped. Every hit keeps
its file and line number, so the report points at the line to change.

An exact pin is a version with one right answer: `"lodash": "4.17.21"`,
`requests==2.31.0`, `serde = "=1.0.215"`, `require github.com/spf13/cobra v1.8.0`.
A range - `^4.17.21`, `>=1.2,<2`, `1.26.*`, `"1.2"`, or Cargo's bare `"1.0"`,
which means `^1.0` - is not a pin, and is left alone rather than guessed at.
When a `package-lock.json` can say which top-level dependency pulled a transitive
name in, the report prints `via express` under it, and `--json` carries
`parents`. A name nothing requires has no parent, and the tool says nothing
rather than guessing one.

Lockfile names are marked `(lock)` in the report, because that is the one that
actually gets installed. A lockfile can carry thousands of names, so by default
the first 400 lockfile-only names are checked and the rest are counted as
"not checked" rather than dropped in silence; `--max-lock <n>` raises the limit
and `--max-lock 0` removes it.

## The rules

1. **Not on the registry** - the name returns 404. Block, and name the package it
   probably meant.
2. **Held by npm security** - the description is "security holding package" or the
   only version ends in `-security`. Block. npm takes over names that were
   typosquatted and leaves them empty.
3. **One keystroke from a popular package** - distance 1 (add, drop, swap or
   replace one character) from a package with a real audience, while the suspect
   itself has under 100k downloads a week. Block. The distance is measured on
   names with lookalike characters folded (`0`/`o`, `1`/`i`/`l`, `5`/`s`, `3`/`e`)
   and a trailing plural ignored, so `b0to3`, `jeIlyfish` and `chalks` are each
   one step from the name they are imitating.
4. **A name from another ecosystem** - `requests` in a `package.json` - installs
   nothing and fails in a way that looks like a typo. It is reported as what it is.
5. **A scope one keystroke from a real one** - `@tyeps/lodash` exists, installs,
   and is not lodash. Block, and suggest `@types/lodash` when the package inside
   the scope is a real one.
5. **Brand new and thin** - created in the last 30 days, one maintainer, under
   1,000 downloads a week. Warn, and say so if it has an install script.
6. **A crate that is not on crates.io, or a Go module path that does not resolve** -
   block, with the nearest crate as the suggestion when there is one. crates.io
   treats `-` and `_` as the same character, so `serde-json` is `serde_json`.
7. **A pinned version that was never published** - the name is real, but the
   version asked for is not on the registry, so the install would fail at
   download time. Block, and name the registry: `version 9.9.9 is not published
   on npm`. Only exact pins are asked about, in every registry that publishes one.
8. **A range nothing published satisfies** - `"react": "^20.0.0"` while the
   newest published version is 19.3.1, `requests>=3.0` while the newest release
   is 2.34.2, `serde = "99.0"` while crates.io is at 1.0.x. The range is compared
   with the versions the registry actually has, and the block names the latest
   real one. Each ecosystem is read with its own grammar: npm's caret, tilde and
   x-ranges, PEP 440's `==`, `!=`, `>=`, `~=` and `==1.2.*`, and Cargo's rules,
   where a bare `"1.2"` means `^1.2` rather than `1.2.x`. A union, a tag, an
   alias, `git+`, `file:` and `workspace:` are reported as not checked, never as
   wrong. A bare word is a dist-tag: `"uuid": "next"` blocks when the package has
   no such tag, and the block lists the tags it does have.
9. **Everything else** - ok.

`test/corpus.js` replays fourteen real incidents - lodahs, crossenv,
`@tyeps/lodash`, expres, chalkk, reqeusts, python3-dateutil, colourama, b0to3 -
through these rules with the registry shape each one had, and checks that five
real packages sitting next to them (express, safe-buffer, cross-spawn, requests,
python-dateutil) are left alone.

Popularity comes from `data/top-npm.json` (625 npm names above one million weekly
downloads, from npm's downloads API), `data/top-pypi.json` (top 1,000 PyPI
projects from hugovk/top-pypi-packages) and `data/top-crates.json` (top 300
crates by downloads, from crates.io). Rebuild the npm and PyPI lists with
`npm run refresh-names`.

## GitHub Action

```yaml
name: slopwright
on: [push, pull_request]
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: <owner>/slopwright@v1
        with:
          path: .
          fail-on: block          # or warn
          sarif-file: slopwright.sarif
          annotations: true       # ::error lines on the diff
```

The action fails the job when a name is blocked, writes a table into the job
summary, annotates the diff, leaves a SARIF 2.1.0 file for code scanning, and
exposes `blocked`, `warned`, `verdict` and `sarif-file` outputs. `docs/ACTION.md`
lists what has been tested here and what can only be tested on the first push.

The Action takes the folder to scan (`path`), more folders in the same run
(`roots`), a `config` file when it is not the nearest `.slopwrightrc.json`, a
`baseline` to adopt it on a project that already has problems, an `html-file`, the
SARIF path, annotations, `fail-on` and `max-lock`. Several roots are scanned in
one run: the summary and the exit code cover all of them.

## Run it without remembering

```bash
slopwright hook install     # in the repository you want protected
```

It writes `.git/hooks/pre-commit` with a marked block, and it only scans when
the staged change touches a manifest or a source file, so an unrelated commit is
not slowed down at all. A blocked name makes the commit fail with the file and
line to fix.

- `slopwright hook remove` takes only the slopwright block out. A hook you wrote
  yourself is left exactly as it was.
- If a pre-commit hook already exists, install refuses and says so. `--force`
  appends the slopwright block and keeps yours.
- The hook uses `slopwright` from your PATH if it is there, otherwise the path it
  was installed from. If neither exists later, it says so and lets the commit
  through rather than blocking you for a tool that is gone.

## When a registry refuses

A 429 or a 5xx is not a crash and not a silent "unknown": the verdict says the
registry refused, with the status, and `evidence.name` is `refused`. One polite
retry on a 429, honouring `Retry-After`, and a budget of three refusals per run so
a flaky registry cannot stall a scan. The names that answered are still reported;
the run exits 2, because something was not checked.

## Speed, and working offline

Three things keep a scan short:

- **Known names cost nothing.** A name on the bundled popular list is real by
  definition, so it is never looked up. On a typical project that is most of the
  tree: 300 popular names scan in about 40ms with zero requests.
- **The rest go in parallel**, eight at a time, 25ms between request starts, with
  the existing retry on 429. The 47 names in Express's own tree scan in about a
  second on a cold cache; the second run is instant.
- **Download counts come in bulk**, one request per hundred names instead of one
  per name.
- **A pinned version is one more request**, and only for packages that are
  pinned.
- **An npm range costs nothing when the latest published version fits it**,
  because `data/top-npm.json` carries that version for every popular name. Only a
  range the latest version does not fit costs one request, and then the full
  published list is what decides it. That is the case worth asking about: an
  older version might still be inside the range.
- **A PyPI or Cargo range is one request**, and only for a name on the popular
  list, because the document that answers the name question already lists every
  published version.

`--offline` never touches the network and answers from the cache, then from
`data/snapshot.json`: recorded registry answers shipped with the tool (188 names,
their published version lists, dist-tags and the pinned-version answers, 256 KB,
dated). A name nobody recorded stays `unknown` and the run exits 2 rather
than guessing. `slopwright update-db` re-records the snapshot from the live
registries; a read-only install says so instead of failing with a stack trace.

## Cache and rate limits

Every registry answer is cached for 24 hours in `.slopwright-cache.json`. The file
carries a format version, drops entries nobody has needed for a week, caps itself
at 5,000 answers, and merges on write - so several roots scanned at the same time
cannot drop each other's answers. Requests
go out one at a time, 120ms apart, with one retry on HTTP 429 that honours
`Retry-After`. `--offline` reads the cache only, which is how the demo runs
without depending on the network.

Neither registry publishes a hard limit: npm's public registry is CDN-fronted and
asks for under five million requests a month; PyPI's JSON API is CDN-cached with
no edge rate limit, but asks for a descriptive User-Agent and no bursts of
thousands. A scan of a normal project is 20-60 requests.

## Tests

```bash
npm test
```

Ninety-two suites, no network. `test/run.js` covers distance, extraction and
every rule. `test/real-tree.js` replays 50 real package names from the Express
4.21.2 and requests sources from recorded registry answers and fails on any
block or warning. `test/versions.js` covers exact pins, and `test/ranges.js`
covers ranges in all three ecosystems: every shape it judges, every shape it
refuses to, and the verdict for each. `test/hidden.js` covers the places a
dependency hides: overrides, resolutions, setup.cfg and setup.py, and
`test/more-locks.js` covers the five lockfiles added in 1.12.0, and
`test/range-fix.js` covers the repair of an impossible range, and `test/policy.js`
covers the per-rule policy, and `test/explain-range.js` covers explain's range
evidence, and `test/multi-root.js` covers several roots in one run, and `test/tags.js` covers
npm dist-tags, and `test/go-replace.js` covers go.mod `replace`, and `test/contract.js` covers the
exit codes, the schema version, the evidence on every verdict, and a tree of every
popular name scanned cold, and `test/parents.js` covers the parent of a
transitive finding, and `test/ignore-expiry.js` covers ignores with a reason and
a date, and `test/sarif-policy.js` covers what the SARIF carries, and `test/audit.js` covers
the lock audit, and `test/fix-plan.js` covers the fix plan as data, and `test/refused.js` covers a
registry that refuses, and `test/cache.js` covers the cache format and
compaction, and `test/rule-examples.js` covers the worked examples and the docs
table generated from them, and `test/replay.js` covers recording and replaying a
run, and `test/since-lock.js` covers `--since-lock`, `test/private-scopes.js` covers
your own scopes, `test/age-policy.js` covers the minimum age, `test/doctor.js`
covers `slopwright doctor`, `test/junit.js` covers `--junit`, `test/scale.js` covers the
size knobs, `test/baseline-dates.js` covers dated baselines, `test/policy-lint.js` covers `slopwright policy lint`, `test/streaming.js` covers the windowed scan, `test/formats.js`
checks that JSON, SARIF, JUnit and HTML agree on the same findings, `test/diff.js` covers `--diff`, `test/unknown-policy.js`
covers what an unchecked name means, `test/report-merge.js` covers
`report --merge`, `test/ignore-add.js` covers `ignore add`, `test/hooks-targets.js` covers the two hooks and `--staged`, `test/github-summary.js` covers `--github-summary`, `test/cache-command.js` covers `slopwright cache`, `test/benchmark.js` covers `slopwright benchmark`, `test/rubygems.js`
covers Ruby, `test/packagist.js` covers PHP, `test/corpus-new-ecosystems.js` checks three real projects for false positives,
`test/explain-all.js` covers `explain --all`, `test/new-ranges.js`
covers ranges in Ruby and PHP, `test/corpus-command.js` covers
`slopwright corpus`, `test/wrong-ecosystem.js` covers the wrong-ecosystem rule, `test/sarif-severity.js` covers how findings rank in code scanning, `test/timeout.js` covers `--timeout`, `test/maven.js` covers Maven, `test/gradle.js` covers Gradle, and `test/nuget.js` covers NuGet, `test/provenance.js` covers provenance, `test/maintainers.js` covers the maintainer change, `test/diff-lock.js` covers `diff-lock`, and `test/policy-file.js` covers the shared policy. The rest cover one feature each -
fix, config, explain, lockfiles, SARIF, the Action, offline, the hook, the
corpus, the schema, flags, paths, regressions, ecosystems, HTML, `--changed`,
the guard and baselines.

`npm run test:live` re-records the registry answers in `test/fixtures/cache.json`.

## Record a run, replay it later

```bash
slopwright check . --record run.json          # today, online
slopwright check . --replay run.json --json   # tomorrow, anywhere, no network
```

`--record` saves every registry answer the run used. `--replay` runs the same
scan with the network off and those answers in hand: the verdicts, the reasons,
the counts and the exit code come out the same. A finding stays reviewable after
the registry has moved on, and nobody has to trust that it still says today what
it said then.

## The contract

From 2.0.0 there is a written contract: `docs/CONTRACT.md`. Exit codes mean one
thing each (0 clean, 1 a finding at your `--fail-on` level, 2 unknown or could
not run), `--json` carries `schemaVersion: 2` and is validated against the schema
it ships, and every verdict carries `evidence` saying whether the name was found,
missing, on the bundled list, or never checked.

## Docs and contract

| Path | What is in it |
| --- | --- |
| `docs/RULES.md` | every rule, its id, an example, and what it does not catch |
| `docs/ACTION.md` | the Action's inputs, outputs, annotations, SARIF, and what is untested |
| `docs/STABLE.md` | exactly what 1.0.0 promises not to change |
| `docs/DEMO.md` | the ninety-second demo, with the expected output of every command |
| `docs/PUBLISH.md` | create, push, tag, publish: the steps that need your accounts |
| `docs/runs/` | three real projects scanned, with counts, timings and what was fixed |
| `schema/check.schema.json` | the shape of `check --json` |
| `schema/explain.schema.json` | the shape of `explain --json` |
| `test/flags.js` | every flag in `--help`, exercised |
| `test/schema.js` | the JSON output checked against those schemas |

## Layout

```
bin/slopwright.js        entry point
src/cli.js              arguments, commands, exit codes
src/extract.js          finds package names in a project
src/registry.js         npm and PyPI calls, cache, pacing
src/distance.js         one-keystroke distance
src/rules.js            the five rules
src/report.js           terminal table and markdown
data/                   popular names, Python standard library
scripts/                refresh names, record test fixtures, action summary
demo-app/               a small app that installs cleanly and dies at runtime
fixtures/               a bad project and a clean project
test/                   unit, false-positive and fix-path suites
```

MIT licensed. Changelog in `CHANGELOG.md`, contribution notes in `CONTRIBUTING.md`.
