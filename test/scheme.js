'use strict';
// 24.3.0: a name is a name in a scheme. npm has scopes, NuGet has dotted ids, Maven has
// groupId:artifactId and a Go module is a path. Each is compared only with its own kind and
// measured on the part a person mistypes, so a Maven artifact is never suggested for a Go
// module however close the letters are.
const assert = require('assert');
const { parseName, comparable, measureOf } = require('../src/scheme.js');
const { nearest } = require('../src/distance.js');

function main() {
  // Parsing: one fixture per scheme.
  assert.deepStrictEqual(parseName('@acme/ui').scheme, 'scoped');
  assert.strictEqual(parseName('@acme/ui').namespace, '@acme');
  assert.strictEqual(measureOf('@acme/ui'), 'ui');
  assert.strictEqual(parseName('Newtonsoft.Json').scheme, 'dotted');
  assert.strictEqual(parseName('Newtonsoft.Json').namespace, 'Newtonsoft');
  assert.strictEqual(measureOf('Newtonsoft.Json'), 'Json');
  assert.strictEqual(parseName('org.springframework:spring-core').scheme, 'coordinate');
  assert.strictEqual(measureOf('org.springframework:spring-core'), 'spring-core');
  assert.strictEqual(parseName('github.com/acme/tool').scheme, 'module-path');
  assert.strictEqual(parseName('github.com/acme/tool').namespace, 'github.com');
  assert.strictEqual(measureOf('github.com/acme/tool'), 'acme/tool');
  assert.strictEqual(parseName('left-pad').scheme, 'plain');

  // Comparable means same scheme and same namespace, and nothing else.
  assert.ok(comparable('@acme/ui', '@acme/uikit'), 'two names in one scope are comparable');
  assert.ok(!comparable('@acme/ui', '@other/ui'), 'a typo never jumps scopes');
  assert.ok(!comparable('@acme/ui', 'ui'), 'a scoped name and a plain name are different names');
  assert.ok(comparable('org.example:artifact', 'org.example:other'), 'one groupId is comparable');
  assert.ok(!comparable('org.example:artifact', 'org.other:artifact'), 'a different groupId is not');
  assert.ok(comparable('github.com/acme/a', 'github.com/acme/b'), 'one host is comparable');
  assert.ok(!comparable('github.com/acme/a', 'gitlab.com/acme/a'), 'a different host is not');

  // Each scheme's near name is drawn from its own scheme, even when a name in another
  // scheme is closer or far more popular.
  const scoped = [{ name: '@acme/ui', weekly: 10 }, { name: 'ui', weekly: 1000000 }, { name: 'ui-x', weekly: 5 }];
  assert.strictEqual(nearest('@acme/ul', scoped).name, '@acme/ui', 'a scoped name suggests a scoped name');

  const dotted = [{ name: 'Newtonsoft.Json', weekly: 10 }, { name: 'NewtonsoftJsom', weekly: 1000000 }];
  assert.strictEqual(nearest('Newtonsoft.Jsn', dotted).name, 'Newtonsoft.Json', 'a dotted id suggests a dotted id');

  const coordinates = [{ name: 'org.example:artifact', weekly: 10 }, { name: 'artifact', weekly: 1000000 }];
  assert.strictEqual(nearest('org.example:artifac', coordinates).name, 'org.example:artifact',
    'a Maven coordinate suggests a coordinate in the same group');

  const modules = [{ name: 'github.com/acme/tool', weekly: 10 }, { name: 'acme-tool', weekly: 1000000 }];
  assert.strictEqual(nearest('github.com/acme/tol', modules).name, 'github.com/acme/tool',
    'a Go module path suggests a module path on the same host');

  // And the negative: when the only near names are in another scheme, there is no
  // suggestion at all rather than a wrong one.
  assert.strictEqual(nearest('org.example:artifac', [{ name: 'artifact', weekly: 1000000 }]), null,
    'a Maven coordinate is not suggested a plain name');
  assert.strictEqual(nearest('github.com/acme/tol', [{ name: 'acme-tol', weekly: 1000000 }]), null,
    'a Go module is not suggested a plain name');
  assert.strictEqual(nearest('@acme/ul', [{ name: 'ul', weekly: 1000000 }]), null,
    'a scoped name is not suggested a bare name');
  // A dot is not an identity, so a dotted id and a plain name may correct each other:
  // npm carries lodash.debounce as an ordinary name and somebody types lodashdebounce.
  assert.strictEqual(nearest('lodashdebounce', [{ name: 'lodash.debounce', weekly: 5 }]).name, 'lodash.debounce',
    'a missing dot is a correction a suggestion may make');
  assert.ok(!comparable('org.example:artifact', 'artifact'), 'a coordinate and a plain name still do not compare');

  console.log('scheme suite passed');
}

main();
