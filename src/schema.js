'use strict';
// A small JSON Schema validator: the subset the two schemas in this repository
// use (type, required, properties, additionalProperties, items, enum, minimum,
// pattern, anyOf, $ref). It is not a general purpose validator, and it says so.

function resolveRef(root, ref) {
  if (!ref.startsWith('#/')) throw new Error('only local refs are supported: ' + ref);
  return ref.slice(2).split('/').reduce((node, key) => node[key], root);
}

function typeOf(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (Number.isInteger(value)) return 'integer';
  return typeof value;
}

function validateNode(schema, value, root, path_, errors) {
  if (schema.$ref) return validateNode(resolveRef(root, schema.$ref), value, root, path_, errors);

  if (schema.anyOf) {
    const local = [];
    for (const option of schema.anyOf) {
      const attempt = [];
      validateNode(option, value, root, path_, attempt);
      if (!attempt.length) return;
      local.push(...attempt);
    }
    errors.push(path_ + ': matches none of the allowed shapes');
    return;
  }

  if (schema.type) {
    const allowed = Array.isArray(schema.type) ? schema.type : [schema.type];
    const actual = typeOf(value);
    const ok = allowed.some((t) => t === actual || (t === 'number' && actual === 'integer'));
    if (!ok) {
      errors.push(path_ + ': expected ' + allowed.join(' or ') + ', got ' + actual);
      return;
    }
  }

  if (schema.enum && !schema.enum.includes(value)) {
    errors.push(path_ + ': "' + value + '" is not one of ' + schema.enum.join(', '));
  }

  if (typeof value === 'string' && schema.pattern && !new RegExp(schema.pattern).test(value)) {
    errors.push(path_ + ': "' + value + '" does not match ' + schema.pattern);
  }

  if (typeof value === 'number' && schema.minimum !== undefined && value < schema.minimum) {
    errors.push(path_ + ': ' + value + ' is below the minimum ' + schema.minimum);
  }

  if (Array.isArray(value) && schema.items) {
    value.forEach((item, i) => validateNode(schema.items, item, root, path_ + '[' + i + ']', errors));
  }

  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const key of schema.required || []) {
      if (!(key in value)) errors.push(path_ + ': missing "' + key + '"');
    }
    const props = schema.properties || {};
    for (const [key, child] of Object.entries(value)) {
      if (props[key]) validateNode(props[key], child, root, path_ + '.' + key, errors);
      else if (schema.additionalProperties === false) errors.push(path_ + ': unexpected key "' + key + '"');
    }
  }
}

function validate(schema, value) {
  const errors = [];
  validateNode(schema, value, schema, '$', errors);
  return errors;
}

module.exports = { validate };
