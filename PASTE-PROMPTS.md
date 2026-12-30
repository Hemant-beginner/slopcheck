# Prompts to paste into your coding agent

One at a time. Paste, let it finish, run the check, then paste the next one.
Never paste two at once: you lose track of what broke.

---

## 1. Orientation (5 minutes)

```
Read every file in this repository. Do not change anything.
Reply with:
1. one line per file saying what it does
2. what is finished and working
3. what is missing or fake
4. the three places most likely to break
Keep it under 250 words. No code.
```

## 2. Prove it runs (5 minutes)

```
Run: npm test
Then run: node bin/slopcheck.js check fixtures/before
Then run: node bin/slopcheck.js check fixtures/clean
Paste the exact output of all three. If a test fails, fix only that failure and
re-run. Do not change the rules or the report format.
```

## 3. The "before" app (20 minutes)

```
Create demo-app/ with:
- package.json that depends on express and lodahs
- index.js that does const { chunk } = require('lodahs') and calls chunk()
- report.py that does import reqeusts
- requirements.txt with requests and reqeusts
- README.md with two commands: how to see it crash, and how slopcheck catches it
Then run npm install --ignore-scripts in demo-app/ and run node index.js.
Paste the exact crash message. Do not fix the crash.
```

## 4. A single demo script (20 minutes)

```
Create demo.ps1 in the repo root for Windows PowerShell. It must:
1. print a heading
2. cd demo-app, run node index.js, show the crash
3. cd .., run node bin/slopcheck.js check demo-app
4. run node bin/slopcheck.js check demo-app --fix
5. run node bin/slopcheck.js check demo-app again
6. cd demo-app, run node index.js, show it working
Stop on the first error and print which step failed. Keep it under 40 lines.
```

## 5. The ignore file (15 minutes)

```
Add .slopcheckignore support. One package name per line, # for comments.
An ignored package shows as "ok (ignored)" in the report and never blocks.
Add a test for it in test/run.js. Do not change any other rule.
```

## 6. Markdown output for the pull request (15 minutes)

```
Add a --summary flag that prints a markdown table of the results (name, ecosystem,
verdict, reason, file:line) instead of the terminal report. Same exit codes.
Add a test that checks the table has one row per package.
```

## 7. The GitHub Action, wired to itself (20 minutes)

```
The repo root already has action.yml. Create a second workflow file
.github/workflows/self-test.yml that runs the action against fixtures/before and
expects it to fail, and against fixtures/clean and expects it to pass.
Use continue-on-error and a final step that checks the two outcomes.
Explain in one line how to read the result on the Actions tab.
```

## 8. When something is broken and you do not know why

```
Something is wrong: <paste the exact command and the exact output>.
Do not guess. First tell me what you think is happening in two sentences, then
list the three files you would read to confirm it, then wait for my go-ahead.
```
