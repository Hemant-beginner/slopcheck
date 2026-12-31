'use strict';
// 19.3.0: deprecation, so a field can leave without the exit being a surprise.
//
// Fields have been added to these documents for ten majors and not one has been removed,
// which cannot hold forever. A field marked deprecated in the schema says what replaces it
// and which schema version will not carry it; a document that uses it still reads, and the
// reader says so. Nothing here refuses a document: a deprecation that breaks a caller is a
// removal with extra steps.
const fs = require('fs');
const path = require('path');

function walk(schema, value, at, out) {
  if (!schema || value === null || value === undefined) return out;
  if (Array.isArray(value)) {
    const itemSchema = schema.items || null;
    value.forEach((element, index) => walk(itemSchema, element, at + '[' + index + ']', out));
    return out;
  }
  if (typeof value !== 'object') return out;
  const properties = schema.properties || {};
  for (const [key, child] of Object.entries(value)) {
    const childSchema = properties[key];
    const here = at ? at + '.' + key : key;
    // A field present as null is not a use of it: writers that always emit a key say
    // nothing by emitting it empty, and warning on that would train people to ignore this.
    if (child === null || child === undefined) continue;
    if (childSchema && childSchema.deprecated) {
      out.push({
        path: here,
        replacement: childSchema.deprecated.replacement || null,
        removeIn: childSchema.deprecated.removeIn || null,
        since: childSchema.deprecated.since || null
      });
    }
    if (childSchema) walk(childSchema, child, here, out);
  }
  return out;
}

function warnings(schema, doc) {
  return walk(schema, doc, '', []);
}

function sentence(warning) {
  return warning.path + ' is deprecated' +
    (warning.replacement ? ', use ' + warning.replacement : '') +
    (warning.removeIn ? '; it is not in schema ' + warning.removeIn + ' and later' : '') + '.';
}

// The schemas themselves are checked: a deprecation that names no replacement and no
// removal version is a field somebody meant to remove and forgot to say when.
function auditNode(node, file, at, problems) {
  if (!node || typeof node !== 'object') return;
  if (node.deprecated && typeof node.deprecated === 'object') {
    if (!node.deprecated.replacement) problems.push(file + ': ' + (at || 'a field') + ' is deprecated with no replacement');
    if (!node.deprecated.removeIn) problems.push(file + ': ' + (at || 'a field') + ' is deprecated with no removal version');
  }
  for (const [key, child] of Object.entries(node)) {
    // A property named "deprecated" is data about a rule, not an annotation on a schema:
    // only the schema nodes under "properties" and "items" carry annotations.
    if (key === 'properties' && child && typeof child === 'object') {
      for (const [name, property] of Object.entries(child)) auditNode(property, file, at ? at + '.' + name : name, problems);
    } else if (key === 'items') {
      auditNode(child, file, at ? at + '[]' : '[]', problems);
    }
  }
}

function audit(schemaDir) {
  const problems = [];
  for (const file of fs.readdirSync(schemaDir).filter((name) => name.endsWith('.json'))) {
    auditNode(JSON.parse(fs.readFileSync(path.join(schemaDir, file), 'utf8')), file, '', problems);
  }
  return problems;
}

module.exports = { warnings, sentence, audit };
