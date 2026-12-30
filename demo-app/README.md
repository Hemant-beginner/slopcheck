# demo-app

A small app an AI coding agent wrote in one pass. It has two fabricated imports:
`lodahs` in JavaScript and `reqeusts` in Python.

## See it break

```bash
npm install
npm ls --depth=0      # lodahs@0.0.1-security is installed
node index.js         # Error: Cannot find module 'lodahs'
```

The install passes. The app dies. `crash.txt` holds the exact output.

## See it caught

From the repository root:

```bash
node bin/slopwright.js check demo-app
node bin/slopwright.js check demo-app --fix
node bin/slopwright.js check demo-app
npm --prefix demo-app install
node demo-app/index.js
```

The first command blocks both names with the file and line. `--fix` rewrites them
to `lodash` and `requests`. The second check is clean, the install runs, and the
app prints the chunks it was always supposed to print.
