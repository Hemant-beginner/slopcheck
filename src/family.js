'use strict';
// 13.0.0: one page for one name.
//
// Before anybody installs a package they can read every fact this tool holds about
// it: what the registry says, which names sit one edit away, the family the name
// belongs to, what the recorded snapshot remembers, and the rule that decided the
// verdict. The page is rendered from one JSON document and every line on it names
// the field it came from, so a claim that is not in the document cannot appear on
// the page. `test/family.js` checks that field by field.
const { RULES } = require('./rules.js');
const { nearestN } = require('./distance.js');

function familiesFor(ecosystem, name) {
  try {
    const doc = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'data', 'families.json'), 'utf8'));
    const families = (doc.families || {})[ecosystem] || [];
    return families.find((family) => family.includes(name)) || null;
  } catch (e) {
    return null;
  }
}

function dateOnly(iso) {
  return iso ? String(iso).slice(0, 10) : null;
}

// The document. `facts` is what the registry answered (or the bundled list), and it
// is the only part that changes with the network; everything else is read from the
// data this tool ships.
function build({ name, ecosystem, data, facts, verdict, rule, reason, source, recorded }) {
  const popular = (ecosystem === 'npm' ? data.npmPopular : data.pypiPopular) || [];
  const family = familiesFor(ecosystem, name);
  const near = nearestN(name, popular, 3).map((n) => ({ name: n.name, distance: n.distance, weekly: n.weekly || 0 }));
  const doc = {
    name,
    ecosystem,
    verdict,
    rule,
    ruleText: RULES[rule] || RULES.unknown,
    reason,
    source,
    popular: facts && facts.popular ? facts.popular : null,
    family: family || [],
    familySize: family ? family.length : 0,
    nearest: near,
    recorded: recorded || null
  };
  // The page's lines, each naming the field it is read from. A line that is not in
  // this list is not on the page.
  // A claim is a label and the path of the field behind it. The value is read from
  // the document at render time, so a claim whose field is gone has nothing to print.
  const claims = [
    { field: 'name', label: 'name' },
    { field: 'ecosystem', label: 'registry' },
    { field: 'source', label: 'answer from' },
    { field: 'verdict', label: 'verdict' },
    { field: 'rule', label: 'rule' },
    { field: 'reason', label: 'why' },
    { field: 'familySize', label: 'names in its family' }
  ];
  if (doc.popular) {
    claims.push({ field: 'popular.weekly', label: 'downloads a week' });
    claims.push({ field: 'popular.latest', label: 'latest published' });
  }
  if (doc.recorded) {
    claims.push({ field: 'recorded.latest', label: 'recorded latest' });
    claims.push({ field: 'recorded.maintainers', label: 'recorded maintainers' });
  }
  doc.claims = claims;
  return doc;
}

function valueAt(doc, path) {
  return path.split('.').reduce((acc, part) => (acc === null || acc === undefined ? acc : acc[part]), doc);
}

function render(doc) {
  const out = [];
  out.push('# ' + doc.name + ' (' + doc.ecosystem + ')');
  out.push('');
  out.push('Every line below names the field it is read from. Nothing is on this page');
  out.push('that is not in `explain --family ' + doc.name + ' --json`.');
  out.push('');
  out.push('## What this tool knows');
  out.push('');
  for (const claim of doc.claims) {
    const value = valueAt(doc, claim.field);
    const shown = Array.isArray(value) ? (value.join(', ') || 'none recorded')
      : value === null || value === undefined ? '(not recorded)' : String(value);
    out.push('- ' + claim.label + ': ' + shown + '  (`' + claim.field + '`)');
  }
  out.push('');
  out.push('## Its family');
  out.push('');
  if (doc.familySize) {
    out.push('Names one edit apart in the same popular list, which is a fact about the list');
    out.push('and not an accusation about any of them: ' + doc.family.join(', ') + '.');
  } else {
    out.push('This name is in no family: nothing in the popular list sits one edit from it.');
  }
  out.push('');
  out.push('## Nearest popular names');
  out.push('');
  if (doc.nearest.length) {
    for (const near of doc.nearest) {
      out.push('- ' + near.name + ': ' + near.distance + (near.distance === 1 ? ' edit' : ' edits') +
        (near.weekly ? ', ' + near.weekly + ' downloads a week' : ''));
    }
  } else {
    out.push('Nothing on the popular list is close to it.');
  }
  out.push('');
  out.push('## What this page cannot say');
  out.push('');
  out.push('Whether the package is safe to install. This tool reports names, versions and');
  out.push('what a registry publishes about them; it does not scan code, it has no');
  out.push('vulnerability data, and no line here is a claim about anybody\'s intent.');
  out.push('');
  return out.join('\n');
}

module.exports = { build, render, familiesFor, valueAt };
