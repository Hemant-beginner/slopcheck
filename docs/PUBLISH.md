# Publish checklist

Everything here needs your accounts, so it is the part the tool cannot do for
you. Each step is a command or a click, in order.

## 1. Create the repository

```bash
cd slopwright
git init
git add .
git commit -m "slopwright 1.0.0"
```

Then create an empty repository on GitHub named `slopwright`, and:

```bash
git remote add origin git@github.com:<owner>/slopwright.git
git push -u origin main
```

Check the pushed tree has no `.slopwright-cache.json` and no `node_modules`
(both are in `.gitignore`).

## 2. Watch the workflows

The first push runs two workflows by itself:

- **ci** - `npm test` on Node 20 and 22.
- **self-test** - the action, three jobs: a clean project passes, a fake name
  fails, and the SARIF file parses.

If `self-test` fails, the likely cause is in `docs/ACTION.md` under "what has
been tested, and what has not".

## 3. Tag the version

```bash
git tag -a v1.0.0 -m "slopwright 1.0.0"
git push origin v1.0.0
```

The action is used as `<owner>/slopwright@v1`. A `v1` tag is what people pin to:

```bash
git tag -a v1 -m "v1"
git push origin v1
```

## 4. Publish to npm (optional)

Only if you want `npx slopwright` to work for other people:

```bash
npm login
npm publish
```

`package.json` has `files` set, so only `bin`, `src`, `data`, `action.yml` and
`README.md` go up. Nothing else in the repository is published.

## 5. Record the demo

`docs/DEMO.md` has the script and the exact commands. Ninety seconds, four
beats: block, explain, fix, the app runs.

## 6. Fill the Devfolio entry

The image is `Slopwright-devfolio.png`. The tagline and description are your call;
`README.md` has the two paragraphs the entry is built from.
