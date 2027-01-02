# The PATH shims

A gate a person has to remember to type is a gate nobody uses. The shims put the gate in
front of the install instead: three small scripts named `npm`, `pip` and `cargo` that sit
on PATH ahead of the real package manager, judge the names an install would add, and only
then hand the same command line to the real one.

## Install

```
slopwright shims --install ~/.slopwright/bin
export PATH="$HOME/.slopwright/bin:$PATH"
```

Put that `export` in your shell profile. To remove the shim, delete the directory from
PATH; nothing else on your machine was changed, and the real package managers were not
moved or renamed.

Run `slopwright shims --install` again after an upgrade: the scripts change when the gate
does. `slopwright shims npm` prints one of them, and `slopwright shims list` says what they
do.

## What they do

For a command that adds a name - `npm install`, `npm i`, `npm add`, `pip install`,
`cargo add`, `cargo install` - each package name is judged by `slopwright add` before the
real command runs:

- **the name is real**: the real command runs, with exactly the arguments you gave it;
- **the name is refused**: the verdict is printed, the shim exits 1, and nothing is
  installed;
- **the name cannot be checked**: the shim exits 2 and nothing is installed. A gate that
  cannot answer is a refusal, not a pass, because a shim that lets an unchecked name
  through fails exactly when the registry is having a bad day.

A version is not a name, so `lodash@4.17.21` is judged as `lodash` and passed through
untouched. Anything that is not an install - `npm test`, `pip --version`, `cargo build` -
goes straight to the real command without a request.

## What they do not do

There is no daemon, no network proxy, and no interception of an install the shim did not
start. A tool that installs packages itself, or a CI step that calls the package manager by
absolute path, does not go through the shim, and the shim does not claim it did.

## Settings

- `SLOPWRIGHT_GATE` - the command that judges a name, when `slopwright` on PATH is not the
  one you want. It may carry arguments: `SLOPWRIGHT_GATE="node /path/to/slopwright.js"`.
- `SLOPWRIGHT_GATE_ARGS` - arguments for the gate, such as `--offline --cache FILE` or a
  repository's own policy flags.
