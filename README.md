# Slopcheck

**Catch the package name your AI made up, before the install runs.**

An AI coding agent writes `import { chunk } from "lodahs"`. The name looks right. The install
succeeds, because someone registered that name years ago and emptied it. The app breaks at 2am,
or worse, the package runs a script at install time.

Slopcheck reads a project, pulls out every package name it asks for, checks each one against
npm and PyPI, and blocks the ones that are fake, one keystroke away from a popular package, or
published last week by a brand new account. It runs as a command and as a GitHub Action.

```
  BLOCK  lodahs    npm   name is held by npm security - one keystroke from lodash
         package.json:7  src/app.js:2
  BLOCK  reqeusts  pypi  not on PyPI - did you mean requests?
         requirements.txt:3  src/report.py:3
  ok     express   npm   well known package
  ok     requests  pypi  well known package

  2 blocked  ·  0 warned  ·  2 ok
  do not install until these are fixed
```

## Run it

Node 18 or newer. No dependencies.

```bash
node bin/slopcheck.js check .            # scan the current folder
node bin/slopcheck.js check src --json   # machine readable
node bin/slopcheck.js check . --fix        # rewrite blocked names to what it probably meant
node bin/slopcheck.js guard -- npm install   # scan first, install only if clean
node bin/slopcheck.js check . --offline  # use only the local cache
```

Exit codes: `0` clean, `1` something is blocked, `2` the path could not be scanned.

`guard` is what makes "blocks the install" true: the install command never runs when a name is
blocked.

## What it reads

| File | What is taken |
| --- | --- |
| `package.json` | dependencies, devDependencies, optionalDependencies, peerDependencies |
| `requirements*.txt`, `constraints*.txt` | one package per line, version specifiers stripped |
| `*.py` | `import x` / `from x import y`, Python standard library skipped |
| `*.js .mjs .cjs .jsx .ts .tsx` | `import ... from`, `export ... from`, `require()`, `import()`, Node builtins skipped |

Every hit keeps its file and line number, so the report points at the line that has to change.

## The rules

1. **Not on the registry** - the name returns 404. Block, and name the package it probably meant.
2. **Held by npm security** - the registry description is "security holding package" or the only
   version ends in `-security`. Block. npm takes over names that were typosquatted.
3. **One keystroke from a popular package** - Damerau-Levenshtein distance 1 (add, drop, swap or
   replace one letter) from a package with a big audience, while the suspect itself has fewer
   than 100k downloads a week. Block.
4. **Brand new and thin** - created in the last 30 days, one maintainer, under 1,000 downloads a
   week. Warn (and say so if it has an install script).
5. **Two edits away** - warn, only for names of six letters or more next to a package with more
   than 5M weekly downloads.

Popularity comes from `data/top-npm.json` (625 names, weekly downloads from the npm downloads API)
and `data/top-pypi.json` (top 1,000 PyPI projects). Rebuild both with `npm run refresh-names`.

## GitHub Action

`action.yml` is a composite action. A repository that contains this folder can be used directly:

```yaml
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: your-name/slopcheck@v1
        with:
          path: .
```

A failing check turns the pull request red before anyone installs the fake package.

## Cache and rate limits

Every registry answer is cached in `.slopcheck-cache.json` for 24 hours. Requests go out one at a
time, 120ms apart, with one retry on HTTP 429 honouring `Retry-After`. `--offline` reads the cache
only, which is how the demo runs without depending on the network.

Neither registry publishes a hard number: npm's public registry is CDN-fronted and asks for under
5 million requests a month; PyPI's JSON API is CDN-cached with no edge rate limit but asks for a
descriptive User-Agent and no bursts of thousands. A scan of a normal project is 20-60 requests.

## What it does not do

- It does not read the code of the package. A real package that turns malicious is invisible here.
- PyPI publishes no download counts, so the PyPI side of the near-name rule is weaker: one edit
  from a popular name is a warning unless the package is thin (under 5 files, no project links).
- Scoped npm packages (`@scope/name`) are checked, but the bulk downloads API does not cover them,
  so they fall back to the warning path.
- Monorepos with many `package.json` files are scanned, but names are deduplicated across them.

## Tests

```bash
npm test
```

Checks over the distance function, the extractor and the rules. No network needed.
