# The 90-second demo

Four beats. Every command below is real and its output is what the shipped
version prints.

## Before you record

```bash
cd slopwright/demo-app
rm -rf node_modules package-lock.json
node ../bin/slopwright.js check . --offline
```

That last line is not part of the demo; it just fills the cache so the recording
never waits on the network.

## Beat 1 - the app breaks (0:00-0:20)

```bash
cd demo-app
npm install
npm start
```

Expected, and captured in `crash.txt`:

```
Error: Cannot find module 'lodahs'
```

Say: the install succeeded. Seventy-two packages went in. The app dies on a name
that was never the one I meant.

## Beat 2 - the check catches it (0:20-0:40)

```bash
cd ..
node bin/slopwright.js check demo-app
```

Expected: four BLOCK lines - `lodahs` (npm), `reqeusts` (PyPI), `serfe` (Cargo)
and `github.com/gin-gonic/ginn` (Go), each with the file and line - then
`4 blocked · 0 warned · 4 ok` and "do not install until these are fixed".
Exit code 1.

Say: it reads the manifests and the imports across four registries. `lodahs` is
a name npm emptied. `reqeusts` does not exist at all. The crate is one keystroke
from serde, and the Go module path simply does not resolve.

## Beat 3 - the evidence (0:40-1:00)

```bash
node bin/slopwright.js explain lodahs
```

Expected: the card - `security holding package`, published 2019-11-25, 9,120
downloads a week, nearest `lodash` one edit away.

Say: this is the part that matters. It does not just say no, it shows why, and
what I probably meant.

## Beat 4 - the fix (1:00-1:30)

```bash
node bin/slopwright.js check demo-app --fix
npm --prefix demo-app install
npm --prefix demo-app start
```

Expected: `--fix` rewrites the npm and PyPI names (Cargo and Go are reported, not
rewritten), the re-scan is clean, and the server answers `[[1,2],[3,4],[5,6]]`.

Say: four files rewritten, the install runs, the app answers. That is the whole
loop.

## If something goes wrong on camera

Run `npm test` in the repository. If the suite passes and the demo still fails,
the problem is the machine, not the code: check `node -v` (18 or newer), then
delete `demo-app/node_modules` and install again.
