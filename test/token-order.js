'use strict';
// 16.2.0: token order. react-dom-router against react-router-dom: transposed words
// are their own shape, not a one-edit name. Splitting on the ecosystem's own
// separators and comparing word sequences is what tells the two apart.
const assert = require('assert');
const { tokens, tokenOrder } = require('../src/distance.js');
const { judgeNpm } = require('../src/rules.js');

function ctx(names) {
  return { popular: names.map((name) => ({ name, weekly: 9000000 })), topNames: new Set(names) };
}

// 1. Ten real transpositions, each found by the word order and named as such.
{
  const cases = [
    ['react-dom-router', 'react-router-dom'],
    ['babel-loader-webpack', 'webpack-babel-loader'],
    ['eslint-config-airbnb', 'airbnb-eslint-config'],
    ['node-fetch-whatwg', 'whatwg-node-fetch'],
    ['date-fns-tz', 'tz-date-fns'],
    ['styled-components-theme', 'theme-styled-components'],
    ['types-node-express', 'express-types-node'],
    ['swr-react-hooks', 'react-hooks-swr'],
    ['ajv-formats-json', 'json-ajv-formats'],
    ['cors-express-middleware', 'express-cors-middleware']
  ];
  for (const [typed, real] of cases) {
    const found = tokenOrder(typed, [{ name: real, weekly: 9000000 }]);
    assert.ok(found, typed + ' should be the words of ' + real + ' in another order');
    assert.strictEqual(found.name, real);
    const verdict = judgeNpm(typed, { status: 404, body: null }, ctx([real]));
    assert.strictEqual(verdict.rule, 'token-order', typed + ' should be a token-order finding, got ' + verdict.rule);
    assert.strictEqual(verdict.verdict, 'block', 'and it blocks');
    assert.ok(verdict.reason.includes(real), 'naming the package it belongs to: ' + verdict.reason);
    assert.ok(verdict.reason.includes('different order'), 'and saying what is wrong: ' + verdict.reason);
  }
  console.log('  ok   ten real transpositions are found, and named as a token-order finding');
}

// 2. Ten near misses that must not be called transpositions: a different word, a
// word missing, a word added, the same order, and one word only.
{
  const misses = [
    ['react-router', 'react-router-dom'],           // a word missing
    ['react-router-dom-extra', 'react-router-dom'], // a word added
    ['react-router-native', 'react-router-dom'],    // a different word
    ['react-router-dom', 'react-router-dom'],       // the same order is the same name
    ['lodash', 'lodash'],                           // one word
    ['eslint-config-airbnb-base', 'eslint-config-airbnb'],
    ['babel-loader', 'webpack-babel-loader'],
    ['types-node', 'express-types-node'],
    ['react-hooks', 'react-hooks-swr'],
    ['date-fns', 'tz-date-fns']
  ];
  for (const [typed, real] of misses) {
    const found = tokenOrder(typed, [{ name: real, weekly: 9000000 }]);
    assert.strictEqual(found, null, typed + ' is not a transposition of ' + real + ': ' + JSON.stringify(found));
  }
  console.log('  ok   ten near misses are not called transpositions');
}

// 3. The separators are the ecosystem's, and a camelCase hump is a boundary: the
// same three words are the same three words however they are written.
{
  assert.deepStrictEqual(tokens('react-router-dom'), ['react', 'router', 'dom']);
  assert.deepStrictEqual(tokens('react_router_dom'), ['react', 'router', 'dom']);
  assert.deepStrictEqual(tokens('reactRouterDom'), ['react', 'router', 'dom']);
  assert.deepStrictEqual(tokens('React.Router.DOM'), ['react', 'router', 'dom']);
  assert.ok(tokenOrder('reactRouterDom', [{ name: 'react-router-dom', weekly: 1 }]) === null,
    'the same words in the same order is not a transposition, however they are written');
  assert.ok(tokenOrder('routerReactDom', [{ name: 'react-router-dom', weekly: 1 }]),
    'and a different order is, however they are written');
  console.log('  ok   separators and camelCase humps are read as word boundaries');
}

console.log('token-order suite passed');
