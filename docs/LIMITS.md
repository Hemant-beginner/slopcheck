# What this tool does not check

Every limit below is written in the code as an annotation, and this page is generated
from them by `scripts/limits.js`. `slopwright limits` prints the same list.

5 limit(s).

- there is no external timestamping authority and no hosted log behind a statement. The times in it are this machine's word, and the statement says so.
- the cases cover the contract - exit codes, counts, fields that must be there. They say nothing about the wording of a reason, which is not part of the contract.
- nothing here executes or analyses an install script. A package with a preinstall hook is reported as having one, not as safe or unsafe because of it.
- a signature made with a local key proves the file did not change here. It does not prove who was at the keyboard, and nothing in this tool claims it does.
- this reads a lock file's text to say what it carries. It does not run the package manager that owns it, so "unchanged" here means the file did not change, not that an install would produce the same tree.

A limit that is not here is not a limit this tool has thought about, which is a
different and worse problem than a limit it has.
