'use strict';
// 24.2.0: a registry's own rules for what counts as the same name.
//
// The three registries disagree about which spellings are one name, and the tool has to
// ask each one in the spelling that registry uses. npm is not case-sensitive and reads an
// underscore as a hyphen; PyPI folds case and runs of punctuation (PEP 503); crates.io is
// case-sensitive, so Foo and foo are two crates and folding them would hide a real
// difference. What was folded is returned with the name, because a person reading the
// evidence should be able to see that the tool asked for something other than what the
// manifest said.

function foldName(ecosystem, name) {
  const raw = String(name == null ? '' : name);
  const applied = [];
  let out = raw;
  switch (ecosystem) {
    case 'npm': {
      if (out !== out.toLowerCase()) { out = out.toLowerCase(); applied.push('lowercased'); }
      if (out.includes('_')) { out = out.replace(/_/g, '-'); applied.push('underscores read as hyphens'); }
      break;
    }
    case 'pypi': {
      if (out !== out.toLowerCase()) { out = out.toLowerCase(); applied.push('lowercased'); }
      const folded = out.replace(/[-_.]+/g, '-');
      if (folded !== out) { out = folded; applied.push('runs of -_. folded to one hyphen'); }
      break;
    }
    case 'cargo':
    default:
      // Nothing is folded: a registry that is case-sensitive gets the name as written.
      break;
  }
  return { name: out, applied };
}

module.exports = { foldName };
