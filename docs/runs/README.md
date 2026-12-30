# Runs over real projects

Three real projects, scanned with the shipped version, on a cold cache. These
are the runs that found the false positives listed in the 0.9.1 changelog, and
they are kept here so the next change can be measured against them.

| Project | What it is | Names | Result | Cold cache |
| --- | --- | --- | --- | --- |
| `webpack.txt` | webpack 5.97.1, from the npm tarball | 100 | 0 blocked, 1 warned | 3.0 s |
| `realworld.txt` | a React + Redux example app | 16 | 0 blocked, 0 warned | 0.3 s |
| `flask.txt` | Flask 3.1.0, from the sdist | 41 | 0 blocked, 5 warned | 0.3 s |

The five warnings in Flask are all the same honest thing: a test file imports a
module that exists only while that test runs (`config_module_app`,
`site_package`). They are reported, and they do not fail the build, because a
name imported only from tests is far more often a fixture than a typo.

The one warning in webpack is `prettier-2`, a real fork with almost no
downloads: two edits from `prettier`, and no audience of its own.

## What these runs fixed

Each of these was a false positive on a real project, and each is now a test in
`test/regress.js`:

1. webpack's `/** @typedef {import("estree")...} */` - a JSDoc type import is
   documentation, not a dependency.
2. webpack's `"[HMR] unexpected require(" + module.id + ")"` - a string that
   contains `require(` is not a dependency.
3. Flask's docstrings contain code samples: `from yourapplication import ...`
   inside a `"""` block is prose.
4. Flask's prose starts with "from the ..." and "import name of your
   application": a line is only an import when it is shaped like one.
5. `_pytest` and `_typeshed` are internals of other packages, and `tomllib` is
   the standard library: none of them is something to install.
6. Flask's own `flaskr` package, and any module that lives in the tree being
   scanned, is not a package to install.
7. `classifiers = ["Programming Language :: Python"]` in `pyproject.toml` is not
   a dependency list.
8. `lodash-es`, `less-loader` and `jest-diff` were warned about for being two
   edits from another package; a package with a real audience of its own should
   never be warned about that.
