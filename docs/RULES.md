# The rules

Every verdict slopwright gives comes from one of these rules. Each has an id,
which appears in `--json`, in `--sarif` and in `explain`.

The tool is deliberately shy. A name it cannot judge is `unknown`, never `ok`,
and an `unknown` makes the run exit 2, because "not verified" and "clean" are
different answers and only one of them is safe to act on.

## `not-on-registry`

The registry has no package by this name. Either it is a typo, or it is a name
an AI made up, and in both cases `npm install` will fail after the rest of the
install has run.

- Example: `reqeusts` on PyPI returns 404; `requests` is one transposition away.
- Verdict: **block**, with the nearest popular name as the suggestion.
- `--fix` rewrites the name when there is a suggestion.

## `unsatisfiable-range`

The name is real, but nothing the registry publishes sits inside the range the
project asks for, so `npm install` cannot resolve it. The range is compared with
the versions the registry actually has: the bundled latest version first, and the
full published list when that is not enough.

- Examples: `"react": "^20.0.0"` while npm's newest is `19.3.1`;
  `requests>=3.0` while PyPI's newest is `2.34.2`; `serde = "99.0"` while
  crates.io is at `1.0.x`.
- Verdict: **block**, naming the range and the latest real version.
- Each ecosystem is read with its own grammar:
  - npm: caret, tilde, x-ranges, comparisons, hyphen ranges, partial versions,
    wildcards, and npm's prerelease rule.
  - PyPI: PEP 440's `==`, `!=`, `>=`, `<=`, `>`, `<`, `~=` and `==1.2.*`. A
    prerelease, post or dev bound, and `===`, are not judged.
  - Cargo: the same shapes as npm, except that a bare `"1.2"` means `^1.2`
    rather than `1.2.x`, and clauses may be separated with a comma. A yanked
    version is not part of what a range can use.
- A union (`||`), an alias (`npm:`), a tag (`latest`), `git+`, `file:` and
  `workspace:` are reported as not checked, never as wrong. A spec that names a
  place rather than a version is not reported as a range at all.

## `security-holding`

npm has taken the name over and serves an empty placeholder from it. The package
exists, installs, and does nothing: it is the wreckage of a name someone
typosquatted before.

- Example: `lodahs` (latest `0.0.1-security`, description "security holding package").
- Verdict: **block**.

## `scope-typo`

The scope is one edit from a scope people actually use, and the package inside it
may be the real name, which is exactly why the install succeeds and nobody
notices.

- Example: `@tyeps/lodash` against `@types/lodash`.
- Verdict: **block**, and the suggestion is the corrected scope when the package
  inside it is a real one.
- `--fix` rewrites the manifest and the lock together. A lock this tool can rewrite
  exactly (`package-lock.json`, `npm-shrinkwrap.json`) is edited as data, keys and all. A
  lock a tool owns (`yarn.lock`, `pnpm-lock.yaml`, `poetry.lock`, `Pipfile.lock`,
  `Gemfile.lock`, `composer.lock`, `mix.lock`, `pubspec.lock`, `go.sum`, a Gradle
  lockfile, `packages.lock.json`) is refused by name, with the command that regenerates
  it, because a manifest fixed alone leaves the two disagreeing.
- `--fix` rewrites the scope when the package inside it is on the registry, and refuses
  when it cannot confirm that: a fix never writes a name nobody can install.
- The scope is read before the name-shape rules, so a scoped name is judged as a scope
  rather than as a name with words in it.
- Scopes on the known list are never flagged, so `@babel/core`, `@types/node`
  and `@sveltejs/kit` stay clean.

## `near-name`

The name is one edit from a popular package, and the name itself has no audience
of its own. That is the shape of a typosquat.

The reason sentence carries its evidence: the name it matched, the number of edits, and
the layout those edits were measured on, so a reader can check the finding without the
docs. `one keystroke from chalk (90.0M downloads/week); 1 edit on the qwerty layout` says
which name, how far, and on what.

The suggestion prefers the popular name the project already resolves elsewhere in the
tree. A project that writes `colour` throughout and types `colur` is pointed at
`colour`, even when `color` is one edit closer, because the tree is the better evidence
of which spelling was meant. The preference only applies to a name that is within reach
of the typo; it never invents a suggestion.

- One edit means add, drop, swap or replace one character, measured after
  folding lookalike characters (`0`/`o`, `1`/`i`/`l`, `5`/`s`, `3`/`e`) and
  ignoring a trailing plural. So `lodahs`, `b0to3`, `jeIlyfish`, `crossenv` and
  `chalks` are each one step from the name they imitate.
- On npm the second condition is concrete: under 100,000 downloads a week.
- On PyPI there are no download counts, so the second condition is a thin
  package: under five files and no project links. With a real package behind it,
  the same distance is only a warning.
- Verdict: **block**, or **warn** when the audience cannot be established.

## `segmented-name`

The name is built out of words rather than mistyped from one: two popular names
joined (`expressvalidator`, `chalkcommander`), or one popular name with a word
beside it (`lodashhelpers`, `chalkanimation`, `mylodash`). Nobody mistypes a word
into another word, so this is a name somebody composed, and the finding says
which words it is made of instead of naming the package it resembles.

- Two names joined: **block** when the registry has no such name, because the
  install fails whatever the name means.
- One name with a word beside it, on the registry: **warn** at most, and never a
  block, because the name is its own package and not a typosquat of the name
  inside it.
- `--fix` refuses it, and says why: there is no single name it should have been.
- A letter typed twice is not a word: `requestss` is still a typo of `requests`.
- The split is read against the popular list the scan already carries, so every
  answer can be checked against the same list the rest of the tool uses.

## `near-name-two-edits`

Two edits from a very popular package (5 million downloads a week or more). Not
proof of anything, but worth a look.

- Example: `exprsss` against `express`.
- Verdict: **warn**.

## `new-and-thin`

Published in the last 30 days, one maintainer, under 1,000 downloads a week. Not
a crime, but it is how a malicious package starts, and the report says so when
there is an install script.

- Verdict: **warn**.

## `look-alike`

The name is spelled in another alphabet and renders as a Latin one: a Cyrillic `о` is
not a Latin `o`, and a registry treats the two as different packages.

- Example: `lоdash` renders as `lodash` and is a different package.
- Verdict: **block** when the name has no audience of its own, **warn** when it exists
  with one, **unknown** when nobody could check it. Above 1,000 weekly downloads the
  name is a package and the rule leaves it alone.
- The table behind it is `data/confusables.json`, grouped by script, and every block
  cites the document it was read from: Unicode Technical Standard #39, Unicode Security
  Mechanisms, version 18.0.0 (revision 34), 2026-08-27, Table 3, read on 2026-12-31. The
  suite fails if a block has no citation, if a letter is claimed by two scripts, or if a
  script ships without a name that fires.
- Fullwidth forms and the mathematical alphanumerics carry no entry, because NFKC folds
  them before the table is read.

## `related-name`

A note, never a finding. The name is a popular name with a variant marker on it, or
the name a variant was made from: `colors` and `color`, `lodash` and `lodash-es`,
`chalk` and `chalkjs`. These pairs are the most common false positive in the tool's own
corpus, and the honest answer is to name the relationship rather than to call either
spelling wrong.

- The note rides beside the verdict in `check --format text`, in `--json` as `note`, and
  in `explain`. It never changes a verdict: a name that blocked still blocks, a name
  that was clean is still clean, and the note is not the rule that decided either.
- The markers are `js`, `es`, `esm`, `cjs`, `mjs`, `node`, `browser`, `web`, `compat`,
  `next`, `legacy`, `lite`, `min`, `umd`, `amd`, `types`, `core`, and a bare `s`.
- Because it is a note, `related-name` cannot appear as a finding and cannot count
  against a project in the false-positive check.

## `clean`

On the registry, with a real audience, and not one edit from something people
mean. A name on the popular list is clean without asking the registry at all.

- Verdict: **ok**.

## `unknown`

The registry could not be asked: offline with no recorded answer, or the registry
refused. Nothing is known either way, and nothing is claimed.

- Verdict: **unknown**, and the run exits 2.

## The corpus

Every name in the real projects shipped under `fixtures/corpus` is a name somebody
depends on, so a rule that fires on one is this tool being wrong. Their name lists are
written down in `fixtures/corpus-names.json` (regenerate with `npm run corpus-names`),
and the suite measures every rule against them: a rule change that fires on a real name
fails before it ships, not after somebody's install.

`slopwright corpus --precision` prints the same measurement per rule: one line for every
rule the tool can report, with the number of findings it produced on those real names. A
rule that fires twice on the shipped projects is a rule that will fire on every project,
and this is where a person sees that before a user meets it.

## The false-positive budget

No rule may fire on the shipped real projects without a written justification, and the
justification lives in `fixtures/corpus-budget.json`: one entry per finding, naming the
name, the registry, the rule and a sentence a reviewer can argue with. A new finding
fails the suite until somebody writes that sentence, and an entry the corpus no longer
produces fails it too, so the table cannot drift into a list of excuses.

The budget is checked two ways in the suite: against the rules directly, and against a
real `slopwright corpus` run.

## The same rules, four registries

| Registry | Existence check | Distance rule | Audience signal |
| --- | --- | --- | --- |
| npm | `registry.npmjs.org` | yes | downloads a week |
| PyPI | `pypi.org` | yes | none published, so a thin package is the signal |
| crates.io | `crates.io/api/v1/crates` | yes | downloads in the last 90 days |
| Go | `proxy.golang.org` | no: a module path is a URL, so a typo simply does not resolve | versions published |

All four check an exact pinned version; see below.

Go is the one registry without a distance rule, on purpose. `github.com/gin-gonic/ginn`
is not one keystroke from `gin` in any useful sense; it is a different path, and the
proxy's 404 is the whole answer.

## Pinned versions, in all four registries

A name that exists can still be asked for at a version that does not.
`"lodash": "9.9.9"`, `requests==9.9.9`, `serde = "=9.9.9"` and
`require github.com/spf13/cobra v9.9.9` all fail at install time, after the
name check has passed. Each registry answers for one version at a time, so that
is one request per pinned package:

| Registry | Version URL |
| --- | --- |
| npm | `registry.npmjs.org/<name>/<version>` |
| PyPI | `pypi.org/pypi/<name>/<version>/json` |
| crates.io | `crates.io/api/v1/crates/<name>/<version>` |
| Go | `proxy.golang.org/<path>/@v/<version>.info` |

Only an exact pin is asked about. `^4.17.21`, `>=1.2,<2`, `1.26.*`, `"1.2"` and
Cargo's bare `"1.0"` (which means `^1.0`) are ranges: they name a set of
versions, so a 404 on one of them would be a false positive waiting to happen.
For Go only released tags are asked about, since a pseudo-version resolves from a
commit rather than a tag. A version nobody could check is `unknown`, not a pass.

## What a rule means in your project

A rule id is also a setting. `.slopwrightrc.json` takes `rules`, mapping a rule id
to `block`, `warn` or `off`. `off` still counts the finding and says so in the
report; it never disappears silently. A misspelled rule id or an unknown severity
is refused when the config loads.

## Where a name is read from

The rules above only run on a name the tool actually found. A dependency hides
in more places than a dependency list, so these are read too:

- `package.json` `overrides` (npm) and `resolutions` (yarn), including nested
  objects and selector keys such as `**/lodash` and `parent/@scope/name`.
- `setup.cfg` `install_requires` and every list in `[options.extras_require]`.
- `go.mod` `replace` directives. A module that is replaced is never downloaded
  from the proxy, so it is not a name to check; a replacement that names a module
  is, and a replacement that names a folder is the project's own code.
- `setup.py`'s quoted requirements in `install_requires`, `extras_require` and
  `tests_require`. The file is read as text and never executed, so a name built
  in a loop or from a variable is not something this claims to see.

Each finding keeps the file, the line and the field it came from.

<!-- examples:start -->

| Rule | What it looks like | Verdict |
| --- | --- | --- |
| `not-on-registry` | `reqeusts` (pypi) - PyPI has no such project, and `requests` is one transposition away. | block |
| `token-order` | `react-dom-router` (npm) - npm has no such name, and its words are react-router-dom's words in a different order: every word was known and the order was wrong. | block |
| `wrong-ecosystem` | `requests` (npm) - Not an npm package, but it is a PyPI package: the manifest mixes ecosystems. | block |
| `unsatisfiable-range` | `react` (npm) - The name is real, but ^20.0.0 has no published version while the newest is 19.3.1. | block |
| `security-holding` | `lodahs` (npm) - The name exists, its only version is 0.0.1-security, and npm holds it because it was typosquatted before. | block |
| `near-name` | `expresss` (npm) - One edit from express, and it has no audience of its own. | block |
| `segmented-name` | `expressvalidator` (npm) - npm has no such name, and it is express and validator joined: nobody mistyped one word into another, so there is no name to suggest. | block |
| `related-name` | `color` (npm) - colors is the same name with an s on the end, so the report carries a note naming both spellings and the verdict stays whatever the registry answer earned. | ok |
| `scope-typo` | `@tyeps/lodash` (npm) - The scope is one keystroke from @types, and the package inside it is a real name, which is why it installs. | block |
| `near-name-two-edits` | `expres` (npm) - Two edits from a package with millions of downloads a week. Not proof, worth a look. | warn |
| `new-and-thin` | `react-helmet-async-helper` (npm) - Published days ago by one maintainer with almost no downloads. | warn |
| `too-new` | `eslint@9.99.0` (npm) - The latest version went out two days ago, under a seven-day minimum age. | warn |
| `clean` | `express` (npm) - On the registry, with a real audience, and not one edit from something else people mean. | ok |
| `unknown` | `some-internal-package` (npm) - The registry was not asked, so nothing is known either way. This is not a pass. | unknown |
| `unattested-release` | `left-pad` (npm) - The release carries no attestation, so nothing proves which source and build produced it. Only a finding under --require-provenance. | warn |
| `maintainer-changed` | `event-stream` (npm) - The maintainers now are not the maintainers recorded when the snapshot was taken, so somebody else can publish this package's next release. | warn |
| `look-alike` | `lоdash` (npm) - The second character is a Cyrillic о, not a Latin o: the name renders as lodash and is a different package, with no audience of its own. | warn |
| `import-alias` | `cv2` (pypi) - OpenCV's module is imported as `cv2`, and PyPI has no project by that name; the distribution is `opencv-python`. No edit distance can know this, so the table does. | block |
| `low-adoption` | `react-codeshift` (npm) - The name exists and is 350 days old with 26 downloads a week: the shape of a package registered to prove a point, which is what a hallucinated name looks like once someone claims it. | warn |
| `dead-override` | `lodahs` (npm) - package.json overrides lodahs, and no dependency in the project asks for it: the override outlived the line it was written for. | warn |
| `unsatisfiable-peer` | `react-dom` (npm) - package.json requires react-dom ^18 as a peer, the lock contains no react-dom, and the install cannot satisfy it: the name is right and the tree is wrong. | block |
| `missing-integrity` | `lodash` (npm) - The lock entry for lodash has a version and nothing else: no integrity hash, no resolved URL. Something wrote that entry by hand. | warn |
| `uuid-mismatch` | `Example` (julia) - The General registry has Example at one UUID and the manifest pins another: the name is right and the package is not the one the registry knows. | block |
| `archived-package` | `HLMdiag` (cran) - The package was on CRAN and is archived: it still installs from the archive, so calling it missing would send somebody to fix something that is not broken. | warn |
| `dependency-confusion` | `@acme/ui` (npm) - The project declares @acme private, and @acme/ui also exists on the public registry, claimed in February 2026: whichever one an install resolves is not obvious, and one of them is somebody else's code. | block |
| `maintainer-set-changed` | `left-pad` (npm) - The recorded snapshot lists two accounts that can publish this package and the registry now lists three, with nobody removed: an account was added, which is how a takeover usually looks. | warn |
| `cross-ecosystem-squat` | `acme-widget` (npm) - A name popular here was claimed on crates.io ten days ago by an account that does not publish it here. The dates and the two account sets are the finding; intent is not observable, so nothing is claimed about it. | warn |
| `deprecated-version` | `acme-legacy` (npm) - The pinned version carries a deprecation message from its publisher. The name is right and the release is not, so the finding is about the version. | warn |
| `yanked-release` | `acme-crate` (cargo) - crates.io took this release out of circulation and records when: the pin still resolves, and what it resolves to is a version the registry has withdrawn. | warn |
| `invalid-signature` | `acme-release` (npm) - The registry served a release whose bytes its own published key does not vouch for. Unsigned is ordinary and reported as unsigned; a signature that does not verify is not. | block |
| `undeclared-import` | `left-pad` (npm) - src/format.js imports left-pad, and package.json declares no such dependency: the import was written before the manifest entry, and the entry never came. | warn |
| `unknown-mapping` | `some_internal_thing` (pypi) - app.py imports some_internal_thing, and the shipped map from import names to distributions does not hold it: the tool says it does not know which package to judge rather than checking the import string as if it were one. | warn |
| `missing-action` | `some-org/does-not-exist@v1` (github) - the workflow uses an action whose repository GitHub does not have, so the build fails at that step - the same mistake as a made-up package, in a place nobody scans. | block |
| `action-unchecked` | `actions/checkout@v4` (github) - the run was offline with no recorded answer for the repository, so the action is unknown rather than clean. | unknown |
| `vendored-package` | `left-pad` (npm) - node_modules/left-pad holds a package the lock never mentions: it installs anyway, and nothing in this tool can see inside it. | warn |
| `unparsed-range` | `react` (npm) - The name is real, but `>=16 <17 \|\| 18.x-beta` is a shape this reader does not parse, so no version was checked. | warn |
| `prerelease-only` | `left-pad` (npm) - Nothing published satisfies `^1.0.0` except `2.0.0-beta.2`, which is a prerelease - the install cannot succeed as written, and the version that would satisfy it is one nobody chose on purpose. | warn |
| `end-of-life-runtime` | `left-pad` (npm) - The tree asks for Node.js 18, which passed its end-of-life date on 2025-04-30 - an unsupported runtime receives no fixes. | warn |
| `drift` | `left-pad` (npm) - This tree asks for two versions of left-pad: 1.3.0 (packages/a/package.json), 1.4.0 (packages/b/package.json). | warn |
| `downgrade` | `left-pad` (npm) - The lock resolves left-pad to 1.9.0, below the 2.1.0 the manifest asks for. | warn |
| `mirror-divergence` | `left-pad` (npm) - The mirror this run's hash chose has 1.3.0 and the next live mirror has 1.2.0, so the same manifest resolves to two different versions depending on which mirror answers. | warn |

<!-- examples:end -->

## What these rules do not do

- They never read the package source. A real package that turns malicious is
  invisible here; this catches names, not code.
- They do not judge whether a package is any good, only whether the name is the
  one someone meant.
- They do not resolve ranges, dist-tags (`latest`, `next`) or private registries.
  A pin that only exists in a private registry will read as not published, which
  is why only exact pins are checked and why the reason names the registry.
- They do not replace a lockfile review, an audit, or `npm audit`.
