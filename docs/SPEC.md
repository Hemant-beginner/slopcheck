# The specification

This file is generated. It describes the documents this tool writes, the exit codes
it uses and the rule ids it can report, and it is written so that another
implementation could be built from it without reading this one.

Tool version: 27.0.0. Document schema version: 40.

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Every name that was checked is real, and no range was impossible. Nothing to do. |
| `1` | At least one finding at the level the caller asked to fail on. By default that is a blocked name. |
| `2` | Something could not be checked, or the command could not run. 2 is never "clean" and never "broken": it means the tool does not know. |

## Documents

Every document carries `schemaVersion`, and a reader must refuse a document whose
version it does not know rather than guess at it.

### slopwright add --json (v40) (`add.schema.json`)

One name judged before it is added: the verdict, the evidence behind it, and what was or was not written to the manifest.

Required: `ecosystem`, `evidence`, `fix`, `manifest`, `name`, `reason`, `rule`, `ruleText`, `schemaVersion`, `verdict`.

| Field | Type | Meaning |
| --- | --- | --- |
| `allow` | object or null | The acceptance in .slopwright/allow that let a blocked name through the gate, and whether it still stands. |
| `budget` | object | The time cap the gate worked inside, and which fallback answered. |
| `ecosystem` | string |  |
| `evidence` | array |  |
| `fix` | object |  |
| `manifest` | object |  |
| `name` | string |  |
| `reason` | string |  |
| `refusal` | object or null | The refusal, when the gate refused: the fix, in the shape a consumer can act on. Null when the gate passed. |
| `rule` | string |  |
| `ruleText` | string |  |
| `schemaVersion` | integer |  |
| `verdict` | string |  |
| `version` | string |  |

### slopwright audit --json (v40) (`audit.schema.json`)

Required: `entries`, `lockfile`, `orphans`, `root`, `schemaVersion`, `summary`, `topLevel`, `version`.

| Field | Type | Meaning |
| --- | --- | --- |
| `entries` | integer |  |
| `lockfile` | string |  |
| `orphans` | array |  |
| `root` | string |  |
| `schemaVersion` | integer |  |
| `summary` | object |  |
| `topLevel` | integer |  |
| `version` | string |  |

### slopwright check --json (v40) (`check.schema.json`)

Required: `filesScanned`, `ignored`, `packages`, `root`, `run`, `schemaVersion`, `skipped`, `summary`, `version`.

| Field | Type | Meaning |
| --- | --- | --- |
| `changed` | object or null |  |
| `config` | string or null |  |
| `diff` | object or null |  |
| `filesScanned` | integer |  |
| `fix` | object |  |
| `history` | object or null |  |
| `ignored` | array |  |
| `outages` | array | Registries that refused enough names in this run to be down: the endpoint, the date, and how many names were not checked because of it. |
| `packages` | array |  |
| `policyFile` | string or null |  |
| `provenance` | object |  |
| `registries` | object |  |
| `registryChanges` | array | What changed at the registry between the first and last answer the archive holds for a name: a version published, versions yanked, a maintainer added or removed, a package deprecated. |
| `replay` | object or null | Present when the run replayed the archive: the date the answers were taken from, the archive file, how many names it held, and that the verdicts are fact-level. |
| `revocations` | array | Names the archive says were revoked since their first recorded answer: gone from the registry, or held by it. |
| `root` | string |  |
| `run` | object |  |
| `runtimes` | array | The runtime floors this tree declares, and the date each one went out of support. A branch the shipped table has no published date for is reported as unknown rather than assumed. |
| `schemaVersion` | integer |  |
| `skipped` | integer |  |
| `skippedPackages` | array | The specs the run did not read, with the reason each was skipped: a tarball, a folder, a git ref or a workspace link is not a registry range. |
| `summary` | object |  |
| `throttle` | object or null | What a rate limit cost this run: the window the limiter settled on per host, the retries it declined to send, and the names left unchecked. Null when nothing was throttled. |
| `timeOrigins` | object | whose clock each time field in this report came from |
| `version` | string |  |

### slopwright diff-lock (`diff-lock.schema.json`)

Required: `added`, `changed`, `from`, `removed`, `schemaVersion`, `summary`, `to`, `version`.

| Field | Type | Meaning |
| --- | --- | --- |
| `added` | array |  |
| `changed` | array |  |
| `from` | any |  |
| `removed` | array |  |
| `schemaVersion` | integer |  |
| `summary` | object |  |
| `to` | any |  |
| `version` | string |  |

### slopwright explain --json (v40) (`explain.schema.json`)

Required: `ecosystem`, `facts`, `name`, `nearest`, `reason`, `rule`, `ruleText`, `schemaVersion`, `verdict`.

| Field | Type | Meaning |
| --- | --- | --- |
| `ecosystem` | string |  |
| `elsewhere` | string or null |  |
| `facts` | array |  |
| `name` | string |  |
| `nearest` | array |  |
| `range` | object or null |  |
| `reason` | string |  |
| `rule` | string |  |
| `ruleText` | string |  |
| `schemaVersion` | integer |  |
| `verdict` | string |  |

### slopwright check --fix --json (v40) (`fix.schema.json`)

Required: `dryRun`, `plan`, `root`, `schemaVersion`, `summary`, `version`.

| Field | Type | Meaning |
| --- | --- | --- |
| `dryRun` | boolean |  |
| `plan` | array |  |
| `root` | string |  |
| `schemaVersion` | integer |  |
| `summary` | object |  |
| `version` | string |  |

### slopwright gate --json (v40) (`gate.schema.json`)

The gate's protocol: a tree path in, this document out, and three exit codes. 0 means every name resolves and the lock carries its integrity, 1 means something was refused and the fix is in the document, 2 means the gate could not check.

Required: `refusals`, `root`, `schemaVersion`, `unverified`, `verdict`.

| Field | Type | Meaning |
| --- | --- | --- |
| `counts` | object |  |
| `exit` | integer |  |
| `lock` | object or null |  |
| `refusals` | array |  |
| `root` | string |  |
| `schemaVersion` | integer |  |
| `unverified` | array |  |
| `verdict` | string |  |
| `version` | string |  |
| `why` | string |  |

### slopwright history --json (v40) (`history.schema.json`)

Required: `changes`, `file`, `rows`, `runs`, `schemaVersion`, `version`.

| Field | Type | Meaning |
| --- | --- | --- |
| `changes` | array |  |
| `file` | string |  |
| `root` | string or null | the root this query was narrowed to, if any |
| `roots` | integer | how many distinct roots the runs in this answer came from |
| `rows` | array |  |
| `runs` | integer |  |
| `schemaVersion` | integer |  |
| `version` | string |  |

### slopwright lock-gate --json (v40) (`lock-gate.schema.json`)

The lock as an install sees it: every entry either resolves to a name that exists and carries the integrity the lock records, or it is refused by name.

Required: `entries`, `lock`, `locks`, `refused`, `root`, `schemaVersion`, `unverified`, `verdict`.

| Field | Type | Meaning |
| --- | --- | --- |
| `entries` | integer | How many packages the lock carries. |
| `lock` | string or null | The lock file, when the tree has exactly one. |
| `locks` | array |  |
| `refused` | array |  |
| `root` | string |  |
| `schemaVersion` | integer |  |
| `unverified` | array |  |
| `verdict` | string |  |
| `version` | string |  |

### slopwright report --merge (v40) (`merge.schema.json`)

Required: `packages`, `run`, `schemaVersion`, `sources`, `summary`, `upgraded`, `version`.

| Field | Type | Meaning |
| --- | --- | --- |
| `packages` | array |  |
| `run` | object |  |
| `schemaVersion` | any |  |
| `sources` | array |  |
| `summary` | object |  |
| `upgraded` | array |  |
| `version` | string |  |

### slopwright policy init --json (v40) (`policy-init.schema.json`)

Required: `detected`, `errors`, `exitCode`, `path`, `root`, `schemaVersion`, `skipped`, `summary`, `version`, `warnings`, `wrote`.

| Field | Type | Meaning |
| --- | --- | --- |
| `detected` | object |  |
| `errors` | array |  |
| `exitCode` | integer |  |
| `path` | string |  |
| `root` | string |  |
| `schemaVersion` | integer |  |
| `settings` | object or null |  |
| `skipped` | array |  |
| `summary` | string |  |
| `version` | string |  |
| `warnings` | array |  |
| `wrote` | boolean |  |

### slopwright policy file (v1) (`policy.schema.json`)

The settings a policy file may carry. The same shape .slopwrightrc.json accepts, without the fields that describe one repository's layout.

| Field | Type | Meaning |
| --- | --- | --- |
| `cache` | string |  |
| `examples` | array | A name and the verdict the policy should give it. `policy test` runs them with no network. |
| `extends` | string | A local path to another policy this one builds on. Resolved from this file. |
| `failOn` | string |  |
| `failOnUnknown` | boolean |  |
| `feeds` | object |  |
| `ignore` | array |  |
| `ignoreDev` | boolean |  |
| `ignorePaths` | array |  |
| `minAgeDays` | any | The minimum age of a release, in days: one number for the whole tree, or a table of them by dependency kind (prod, dev) and by scope. A package takes the first that applies: its scope, its kind, then default. |
| `offline` | boolean |  |
| `policyFile` | string |  |
| `policyVersion` | integer | The shape of this document. A version this tool does not know is refused rather than guessed at. |
| `rules` | object |  |
| `scopes` | array |  |
| `waiverBudget` | object | How many waivers this policy tolerates, in total or per ecosystem. Going over it is a refusal. |

### slopwright refusal document (v40) (`refusal.schema.json`)

What the gate writes when it refuses a name: the fix, in the shape a consumer can act on without a scan of its own and without retrying the same name.

Required: `ecosystem`, `fix`, `name`, `reason`, `rule`.

| Field | Type | Meaning |
| --- | --- | --- |
| `ecosystem` | string |  |
| `fix` | object |  |
| `name` | string |  |
| `reason` | string |  |
| `rule` | string |  |

### slopwright resolve document (`resolve.schema.json`)

Required: `failures`, `resolved`, `root`, `schemaVersion`, `summary`, `unchecked`, `version`.

| Field | Type | Meaning |
| --- | --- | --- |
| `failures` | array |  |
| `resolved` | array |  |
| `root` | string |  |
| `schemaVersion` | integer |  |
| `summary` | object |  |
| `unchecked` | array |  |
| `version` | string |  |

### slopwright rule catalogue (v40) (`rules.schema.json`)

Required: `generated`, `note`, `rules`.

| Field | Type | Meaning |
| --- | --- | --- |
| `generated` | string |  |
| `note` | string |  |
| `rules` | array |  |
| `schemaVersion` | integer |  |
| `version` | string |  |

### slopwright scan-diff (v40) (`scan-diff.schema.json`)

Required: `appeared`, `changed`, `from`, `schemaVersion`, `summary`, `to`, `version`, `wentAway`.

| Field | Type | Meaning |
| --- | --- | --- |
| `appeared` | array |  |
| `changed` | array |  |
| `from` | any |  |
| `schemaVersion` | integer |  |
| `summary` | object |  |
| `to` | any |  |
| `version` | string |  |
| `wentAway` | array |  |

### slopwright triage (v40) (`triage.schema.json`)

Required: `counts`, `decisions`, `generated`, `ledger`, `owners`, `queue`, `root`, `schemaVersion`, `version`.

| Field | Type | Meaning |
| --- | --- | --- |
| `counts` | object |  |
| `decisions` | array |  |
| `generated` | string |  |
| `ledger` | array |  |
| `owners` | array |  |
| `queue` | object |  |
| `root` | string |  |
| `schemaVersion` | any |  |
| `version` | string |  |

### slopwright versions --json (v40) (`versions.schema.json`)

Required: `root`, `rows`, `schemaVersion`, `summary`, `version`.

| Field | Type | Meaning |
| --- | --- | --- |
| `root` | string |  |
| `rows` | array |  |
| `schemaVersion` | any |  |
| `summary` | object |  |
| `version` | string |  |

## Commands

Every command reads a project, writes to standard output, and exits with one of the
codes above. A command that writes a document to a file says which file.

- `add`
- `allow`
- `archive`
- `attest`
- `audit`
- `audit-export`
- `audit-trail`
- `benchmark`
- `cache`
- `check`
- `comment`
- `completions`
- `conformance`
- `contract`
- `corpus`
- `decisions`
- `demo`
- `diff-lock`
- `digest`
- `doctor`
- `evidence`
- `explain`
- `fix`
- `fleet`
- `gate`
- `gate-log`
- `guard`
- `history`
- `hook`
- `ignore`
- `init`
- `ledger`
- `limits`
- `lock-gate`
- `manifest`
- `monitor`
- `policy`
- `registry`
- `report`
- `review`
- `scan-diff`
- `shims`
- `triage`
- `update-db`
- `versions`
- `why`

## Rule ids

A rule id is permanent. A policy, a baseline and a waiver all refer to one, so an id
is never reused for a different rule.

| Rule id | Severity | What it means |
| --- | --- | --- |
| `action-unchecked` | unknown | The workflow uses an action this run could not check: GitHub was rate limiting, the network failed, or the run is offline with no recorded answer. Unknown is not clean. |
| `archived-package` | warn | The package was on CRAN and has been archived: it still installs, from the archive rather than the current index. That is a fact about its maintenance, not a reason to think the name is wrong. |
| `clean` | ok | The name is on the registry, has a real audience, and is not one edit from something else that people mean. |
| `cross-ecosystem-squat` | warn | A name that is popular in one ecosystem has been claimed in another registry recently, by accounts that are not the accounts publishing it here. That is evidence, not a verdict: nobody can see intent, so the finding names the dates and the accounts and stops. |
| `dead-override` | warn | An override forces a version of a package that nothing in the project depends on. It is not dangerous, it is stale: the dependency it was written for is gone, and the override stayed. |
| `dependency-confusion` | block | A name this project treats as private also exists on the public registry. Whichever one an install resolves is not obvious to the person running it, and one of the two is somebody else's code. |
| `deprecated-version` | warn | The name is right and the release is not: the publisher marked this exact version deprecated, and npm publishes the message with it. |
| `downgrade` | warn | The version a lock resolves is lower than the version the manifest asks for. That is how a rollback looks, and also how a mistake looks. |
| `drift` | warn | The same package is asked for at more than one version in this tree. A bug that only happens in one directory is usually two versions of one dependency. |
| `end-of-life-runtime` | warn | The tree asks for a runtime branch that has passed the date its maintainers gave for support. An unsupported runtime receives no fixes, so a vulnerability in it stays a vulnerability. |
| `import-alias` | block | The name is the module you import, not the package you install. The right name is in the table beside it, so the fix is a rename and not a guess. |
| `invalid-signature` | block | The registry served a release its own published key does not vouch for. Unlike an unsigned package, which is the normal state of most of the registry, this is the one case where the bytes do not match what was signed. |
| `look-alike` | block | The name reads as a popular package in a different alphabet: Cyrillic or Greek letters that render the same. Nobody types that by accident, and the two names are two different packages. |
| `low-adoption` | warn | The package exists, is under a year old and has almost no downloads. That is not a crime, but it is the shape of a name registered to prove a point, and it is what a hallucinated name looks like once somebody claims it. |
| `maintainer-changed` | warn | The set of people who can publish this package is not the set recorded in the snapshot this tool shipped, so the package that was safe when it was recorded is published by somebody else now. |
| `maintainer-set-changed` | warn | Somebody was added to the list of accounts that can publish this package, and nobody was removed. A takeover is usually an account added rather than the only account removed, so the set is the fact worth reporting. |
| `mirror-divergence` | warn | Two mirrors for one ecosystem answered differently for the same name. A team behind a proxy has two sources of truth, and the run cannot say which answer an install will see. |
| `missing-action` | block | The workflow uses an action whose repository GitHub does not have. The build fails at the first step that needs it, and a made-up action is the same mistake as a made-up package in a place nobody scans. |
| `missing-integrity` | warn | The lock entry has no integrity hash and no resolved URL, so nothing records what was downloaded or from where. That is evidence the lock was written by hand or by a tool that is not the package manager; it is not evidence that the package is bad. |
| `near-name` | block | The name sits one edit from a popular package, and the name itself has no audience of its own. That is the shape of a typosquat. |
| `near-name-two-edits` | warn | The name sits two edits from a very popular package. Not proof, but worth a second look. |
| `new-and-thin` | warn | The package is new, has one maintainer, and almost no downloads. That is not a crime, but it is how a malicious package starts. |
| `not-on-registry` | block | The registry has no package by this name. Either it is a typo, or it is a name an AI made up. |
| `prerelease-only` | warn | Nothing published satisfies the range except a prerelease. The install cannot succeed as written, and the version that would satisfy it is one nobody chose on purpose. |
| `related-name` | ok | The name is a popular name with a variant marker on it, or the name a variant was made from: the same name, not a different word. It is a note and never a finding, because the marker says which spelling the project chose and nothing about whether the name is wrong. |
| `scope-typo` | block | The scope is one keystroke from a scope people actually use. The package inside it may be the real name, which is exactly why it installs. |
| `security-holding` | block | npm has taken this name over and serves an empty placeholder from it, so installing it gives you nothing that anyone meant. |
| `segmented-name` | block | The name is built out of words: two popular names joined, or one popular name with a word beside it. Nobody mistyped a word into another word, so this is a name somebody composed, not a misspelling of the name it resembles. |
| `token-order` | block | The name is made of the same words as a popular package, in a different order. Nobody mistypes a word into another word: they knew every word and put them in the wrong order, which is a likelier mistake than a misspelling and a likelier one to be made twice. |
| `too-new` | warn | The latest version went out more recently than the minimum age you set. Nothing about the name, everything about the release: give it time to be read. |
| `unattested-release` | warn | The release publishes no attestation, so nothing proves which source and build produced it. Only asked for with --require-provenance. |
| `undeclared-import` | warn | The code imports a package the manifest never declares. The import is usually written first and the manifest entry never follows, and the build fails on a name that was never installed. It is not a typo: it is a dependency the tree does not know it has. |
| `unknown` | unknown | The registry could not be asked, so nothing is known either way. |
| `unknown-mapping` | warn | The import name is not in the shipped map from import names to distributions, so this tool does not know which package to judge. Checking the import string as a distribution would check the wrong name and call the difference a typo. |
| `unparsed-range` | warn | The name is real, but the range is a shape this tool cannot read, so nothing about the version was checked. Silence would read as clean. |
| `unsatisfiable-peer` | block | The name is right and the requirement cannot be met: the project asks for a peer that its locked tree does not contain. Reporting that as a typo sends somebody looking for a misspelling that is not there. |
| `unsatisfiable-range` | block | The name is real, but no version the registry publishes is inside the range the project asks for, so the install cannot resolve. |
| `uuid-mismatch` | block | Julia packages are keyed by UUID, and the manifest pins a different one than the registry holds under that name. The name is right and the package is not the one the registry knows, which a name check cannot see. |
| `vendored-package` | warn | A package sits in a vendored directory that the lock does not mention. It installs anyway and every check this tool makes is blind to it, which is what a hand-copied package looks like. |
| `wrong-ecosystem` | block | The name is a package in another ecosystem, not this one. Somebody copied it from the wrong manifest, and the install fails for a reason that looks like a typo. |
| `yanked-release` | warn | The registry took this release out of circulation: a yanked crate, or a yanked PyPI release. The name is right and the version is not, so a pin to it is the thing to look at. |
