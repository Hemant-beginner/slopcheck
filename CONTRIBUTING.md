# Contributing

Small project, three rules.

1. **No dependencies.** Slopwright runs on Node 18+ with nothing installed. A
   pull request that adds a package needs a reason in the description.
2. **A rule change needs a test.** Every verdict in `src/rules.js` has a case in
   `test/run.js`. If you change a threshold, add the case that would have caught
   the old behaviour, and a case for a real package that must not be blocked.
3. **Run the suite before you push.**

```bash
npm test          # unit, fix path, false-positive suite (no network)
npm run test:live # optional, re-records the registry answers in test/fixtures
```

## Adding a registry

1. Add a `pypi`-style method to `src/registry.js` that returns
   `{ status, body }` and never throws.
2. Add a `judge<Registry>` function to `src/rules.js`.
3. Extend the extractor so the ecosystem's files are read.
4. Record fixtures for it, and add one test that blocks a fake name and one that
   passes a real one.

## Reporting a false positive

Open an issue with the package name, the registry, the verdict, and the line
Slopwright printed. False positives are treated as bugs, not tuning.
