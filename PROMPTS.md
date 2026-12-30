# Prompts, if you want to change something

The product is finished. These are the only prompts worth pasting, and each one
is written to keep a coding agent from wandering.

## 1. Make the agent read before it writes

```
Read every file in this repository. Do not change anything yet.
Reply with: one line per file, what is finished, what is stubbed,
and the three places most likely to break. Under 250 words, no code.
```

## 2. Prove it still works after any change

```
Run: npm test
Then: node bin/slopwright.js check demo-app
Then: node bin/slopwright.js check fixtures/clean
Paste the exact output. If a test fails, fix only that failure.
Do not change the rules, the thresholds or the report format.
```

## 3. Add an ignore file (optional, 15 minutes)

```
Add .slopwrightignore support: one package name per line, # for comments.
An ignored package shows as "ok (ignored)" and never blocks.
Add a test in test/run.js. Change nothing else.
```

## 4. When something breaks and you do not know why

```
Something is wrong: <paste the command and the exact output>.
Do not guess. Say what you think is happening in two sentences,
list the three files you would read to confirm it, then wait for my go-ahead.
```

## 5. Before you touch a rule

```
I want to change this rule: <paste the rule from src/rules.js>.
Show me the current behaviour on fixtures/before and on the real trees in
test/fixtures/real-tree. Then propose the change and the test that proves it.
Do not edit anything until I say go.
```
