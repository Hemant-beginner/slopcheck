# Devfolio submission copy — Slopwright

Field by field. Everything in this file is either measured from the repo or from the
receipt run it ships with. Nothing here is a claim the tool cannot back up.

---

## Project name

```
Slopwright
```

## Tagline (57 characters, fits Devfolio's short field)

```
It puts the right package name back, and refuses what it cannot prove.
```

Shorter alternates, if the field is tighter:

```
Finds the package name your AI made up, then repairs it.
```

```
The typo catcher that fixes the typo instead of deleting the line.
```

## One-line summary (for the project card)

```
Slopwright reads a project, checks every package name it asks for against eight real
registries, blocks the ones that are invented or one keystroke from a popular package,
and repairs the ones it can prove - renaming to the real package, not deleting the line.
```

## Description (long field, markdown)

### The problem

An AI coding agent writes `import { chunk } from "lodahs"`. It looks correct. It runs.
`npm install` even succeeds, because npm has a `lodahs` that someone registered years ago
and then abandoned, and npm's security team has since put the name on hold. The app dies
at 2am with `Cannot find module 'lodahs'`, and the wrong package is sitting in
`node_modules` the whole time.

This is not a rare failure. It is the normal failure mode of code written by a model that
knows what a package is called approximately. The name is plausible, the shape is right,
one keystroke is wrong.

Existing tooling does not catch it. Linters do not read `requirements.txt`. Dependency
auditors check the packages that are installed, not the names that were typed. The tools
that do look for typos in dependency names mostly **delete the offending line** and tell
you to work it out, which turns a two-second fix into a broken build and a search.

### What Slopwright does

Point it at a folder:

```
$ slopwright check demo-app

  BLOCK  github.com/gin-gonic/ginn  go     no such module on the Go module proxy
         go.mod:7
  BLOCK  lodahs                     npm    name is held by npm security - one keystroke from lodash
         package.json:13  index.js:4
  BLOCK  reqeusts                   pypi   not on PyPI - did you mean requests?
         requirements.txt:2  report.py:4
  BLOCK  serfe                      cargo  not on crates.io - did you mean serde?
         Cargo.toml:8
  ok     express                    npm    well known package

  4 blocked  ·  0 warned  ·  4 ok  ·  0 unchecked
  do not install until these are fixed
```

Every finding is a card, not a sentence. It carries the file and line, the published date
of the package that exists under that name, its weekly downloads, whether a registry has
it on security hold, the nearest real package by edit distance, and the one rule that
decided the verdict. `slopwright explain <name>` prints the same card for a name on its own.

Then the part that makes it different:

```
$ slopwright check demo-app --fix

  fixed   lodahs    -> lodash     package.json:13, index.js:4
  fixed   reqeusts  -> requests   requirements.txt:2, report.py:4
  fixed   serfe     -> deleted    Cargo.toml:8   (serde is already declared three lines down)
  kept    github.com/gin-gonic/ginn   go   no proof of intent - left alone, still blocked

  1 blocked  ·  5 ok
```

`--fix` writes the **right name in**, and only when the intent is provable: exactly one
edit away from a package that exists, that package is popular enough that a model would
have meant it, and the shape of the line agrees (a Python import gets a Python package, a
Cargo dependency gets a crate). When the proof is not there, it refuses and says why. The
demo's Go module is the refusal: `ginn` is one character from `gin`, but the module path
is fully qualified and the tool will not guess which of several real modules was meant.
Refusing is the correct output. A repair tool that guesses is worse than no repair tool.

After the repair the demo app runs. That is the last screenshot: `npm install`,
`node index.js`, `curl localhost:3000`, `[[1,2],[3,4],[5,6]]` - `lodash.chunk` answering
correctly, called by code the tool never touched.

### How it works

1. **Read.** Walk the project and pull every package name it asks for, out of
   `package.json`, lockfiles, `requirements.txt`, `pyproject.toml`, `Cargo.toml`,
   `go.mod`, `Gemfile`, `composer.json`, `pom.xml`, Gradle files, `.csproj`, and the
   imports in source files. Each name keeps its file and line.
2. **Check.** Ask the registry that owns the name what it knows: does it exist, when was
   it published, how many weekly downloads, is it on hold or deprecated, who maintains it.
   Eight ecosystems: **npm, PyPI, crates.io, the Go module proxy, RubyGems, Packagist,
   Maven Central, NuGet.** A name a registry cannot answer for is reported as unchecked
   and makes the run exit 2 - never silently passed.
3. **Judge.** Rules, each with a sentence and a threshold: no such package; one keystroke
   from a popular package; published in the last week by a new account; a name on security
   hold; a version range that cannot exist; the wrong ecosystem's name in the wrong file.
   The verdict is `ok`, `warn` or `block`, and the rule that decided is named.
4. **Repair, or refuse.** `--fix` renames what it can prove and leaves the rest, with the
   reason. `--fix --dry-run` shows every change and writes nothing.
5. **Answer.** Exit 0 clean, 1 blocked, 2 incomplete. `--json`, `--sarif`, `--html`
   (one self-contained page), `--summary` (markdown), `--github-annotations` for CI.
   `slopwright guard -- npm install` scans first and only runs the install if the scan is
   clean. The GitHub Action does the same on every pull request.

Nothing leaves the machine that the flags do not name. There is no account, no telemetry,
no server. An offline snapshot ships in the repo so a scan works on a plane and in CI
without network access; names it could not judge offline are counted apart and the run
exits 2 rather than pretending.

### The eight ecosystems

| Ecosystem | Files it reads | `--fix` writes |
| --- | --- | --- |
| npm | `package.json`, lockfiles, imports | the name, in the manifest and the import |
| PyPI | `requirements.txt`, `pyproject.toml`, imports | the name, keeping extras and specifiers |
| Cargo | `Cargo.toml` | the name, or deletes the line when the right crate is already declared |
| Go | `go.mod` | the module path |
| RubyGems | `Gemfile` | the name, and the range in Ruby's own shape (`~> 99.0` becomes `~> 7.2.1`) |
| Packagist | `composer.json` | the name, in the constraint's shape |
| Maven | `pom.xml`, Gradle files | the artifact, keeping group and version |
| NuGet | `.csproj`, `packages.config` | the package id |

A ninth is a data file and a rule, not a rewrite: the rule engine, the fixer and the
report are shared.

### Why it is different

Every other tool in this category deletes the bad line. Slopwright puts the right name in,
and refuses what it cannot prove. The difference is the whole product: a build that keeps
working versus a build that stops and a person who has to work out what the model meant.

Three smaller differences that come from the same place:

- **A refusal is a feature, and it is visible.** The report shows the name it would not
  touch and the reason, so the human sees the tool's judgment instead of an empty result.
- **Nothing passes silently.** No files to scan, a name nobody could check, an unreadable
  baseline, a history file that will not parse: each is exit 2, not 0. A green check that
  means "I did not look" is the failure this tool exists to prevent.
- **Real repositories are the test corpus.** Every bug found in the last month came from
  running the tool over real projects, not from a fixture: a Cargo rename that would have
  produced a duplicate TOML key, a Ruby range in the wrong shape, a name a private feed
  would not answer for.

### What it does not do

Said plainly, because a judge should hear it from us:

- **It is not a malware scanner.** It judges names, provenance and age, not what a package
  does when it runs. A real package with a bad payload passes.
- **It does not prove intent.** A rename happens only when the evidence lines up; when it
  does not, the name stays blocked and a person decides. That means some wrong names
  survive the fix and need a human.
- **Eight ecosystems, not all of them.** Conda, Hex, Pub, CocoaPods and vendored
  dependencies are not read. A project in one of those gets an honest "nothing to scan"
  and exit 2.
- **Offline mode is a snapshot.** It is as current as the last `update-db`, and a name
  published since then reads as unknown rather than as safe.
- **The popularity thresholds are ours.** A package with a small, real audience can look
  like a typo. The rules are in `data/rules.json` with their numbers, and `--ignore` and a
  baseline exist so a project can disagree without forking.
- **No auto-fix in CI by default.** The Action reports and blocks; it does not rewrite a
  pull request. Repair is a local, reviewable step on purpose.

### Built with

Node 18+, no runtime dependencies. Plain JavaScript, a hand-written rule engine, registry
fixtures recorded from live responses, and a test suite of 100+ files that runs in about a
minute with no network.

---

## Screenshots, in upload order

Devfolio shows these in a gallery, so the order tells the story:

1. `slopwright-shot-1-hero.png` — what the tool is, one line, on the demo app's four names.
2. `slopwright-shot-2-written.png` — the four names as the AI wrote them, file and line.
3. `slopwright-shot-3-evidence.png` — the evidence cards: published date, downloads, hold
   status, nearest real name, the rule that decided.
4. `slopwright-shot-4-diff.png` — the exact diff `--fix` wrote.
5. `slopwright-shot-5-counts.png` — 4 blocked before, 1 after, and the refusal that stayed.
6. `slopwright-shot-6-app.png` — the app answering after the repair.

## Links to fill in before submitting

- Repo: `https://github.com/<owner>/slopwright` (the rename is the owner's to confirm)
- Demo video: not recorded yet
- Try it: `npx github:<owner>/slopwright check .`
