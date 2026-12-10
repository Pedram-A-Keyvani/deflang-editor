// Which language a definition's body is coloured as: node --test tests/grammar.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const lib = require('../lib');
const grammar = require('../syntaxes/def.tmLanguage.json');

const bodies = Object.entries(grammar.repository)
  .filter(([name]) => name.endsWith('-def'))
  .map(([name, rule]) => [name.slice(0, -'-def'.length), new RegExp(rule.begin)]);
const bodyOf = line => bodies.filter(([, begin]) => begin.test(line)).map(([language]) => language);

test('a definition line opens a body in its language', () => {
  for (const [line, language] of [
    ['python count of A0', 'python'],
    ['python[written] for each A0 in A1 : A2', 'python'],
    ['python[written, later] cache A0', 'python'],
    ['python[regex] (A0: \\d+) dollars', 'python'],
    ['verbatim python set A0 to A1', 'python'],
    ['internal shared python[written] repeat A0 times : A1', 'python'],
    ['html site page', 'html'],
    ['css[written] site style', 'css'],
    ['javascript web script', 'javascript'],
    ['rust double A0', 'rust'],
    ['def python count of A0', 'python'],
    ['def as written python A0 is A1', 'python'],
  ]) assert.deepEqual(bodyOf(line), [language], line);
});

test('a C word opens C bodies under its given lines, and cshared opens C', () => {
  const ccode = new RegExp(grammar.repository['ccode-def'].begin);
  for (const line of ['ccode A0 + A1', 'beside ccode A0 - A1', 'naming ccode give A0', 'ccode a new table'])
    assert.ok(ccode.test(line), line);
  for (const line of ['def A0 squared', 'say ccode', '    ccode A0', '// ccode A0 + A1']) assert.ok(!ccode.test(line), line);
  assert.ok(new RegExp(grammar.repository['cshared-block'].begin).test('cshared'));
  const given = new RegExp(grammar.repository['ccode-def'].patterns[0].match);
  assert.ok(given.test('    given int, int, gives bool'));
  assert.ok(!given.test('        return A0 > A1;'));
  const kernel = new RegExp(grammar.repository['kernel-line'].match);
  assert.ok(kernel.test('kernel each for each A0 in A1 : A2'));
  assert.ok(kernel.test('kernel repeat repeat A0 times : A1'));
  assert.equal(grammar.repository['ccode-def'].patterns[1].patterns[0].include, 'source.c');
});

test('a def-lang line opens no body in another language', () => {
  const def = new RegExp(grammar.repository.def.match);
  for (const line of ['def say A0', 'def[written] repeat A0 times : A1', 'internal def the secret',
    'def a page about python', 'say python', 'shared port is 8000', 'use core', '// python is a comment',
    'pythonic A0', 'language python', '    python A0']) assert.deepEqual(bodyOf(line), [], line);
  for (const line of ['def say A0', 'def[written] repeat A0 times : A1', 'internal def the secret'])
    assert.ok(def.test(line), line);
});

test('a definition with a modifier in front has a Python body', () => {
  const text = ['verbatim python set A0 to A1', '    import re', 'say 1'].join('\n');
  const index = lib.indexText('main.def', text, new Set(['python']));
  assert.deepEqual([...index.definitionLines], [0]);
  assert.deepEqual([...index.pythonLines], [1]);
  assert.equal(index.defs[0].pattern, 'set A0 to A1');
});

// every definition in another language in the libraries next to this folder
const LIBRARIES = process.env.DEFLANG_LIB || path.join(__dirname, '..', '..', 'deflang-lib');
test('every such line in the libraries is recognized', { skip: !fs.existsSync(LIBRARIES) }, () => {
  const walk = folder => fs.readdirSync(folder, { withFileTypes: true }).flatMap(entry =>
    entry.name.startsWith('.') ? [] : entry.isDirectory() ? walk(path.join(folder, entry.name))
      : entry.name.endsWith('.def') ? [path.join(folder, entry.name)] : []);
  const files = walk(LIBRARIES).map(file => [file, fs.readFileSync(file, 'utf8')]);
  const languages = lib.languageNames(files.map(f => f[1]));
  let found = 0;
  for (const [file, text] of files) {
    const index = lib.indexText(file, text, languages);
    for (const def of index.defs) {
      if (def.alias || def.language === 'def') continue;
      found++;
      assert.deepEqual(bodyOf(index.lines[def.line]), [def.language], `${file}:${def.line + 1}`);
    }
  }
  assert.ok(found > 50, `only ${found} definitions found`);
});

test('machine words, with flags in brackets, open C bodies too', () => {
  const machine = new RegExp(grammar.repository['machine-def'].begin);
  for (const line of ['machine A * B', 'beside machine A = B', 'looser machine A then B', 'machine[for SIGN in [>=, >, <=, <]] A SIGN B'])
    assert.ok(machine.test(line), line);
  assert.equal(grammar.repository['machine-def'].patterns[1].patterns[0].include, 'source.c');
});

test('a hook with a name is def-lang, one without is C', () => {
  const named = new RegExp(grammar.repository['named-hook-line'].begin);
  const c = new RegExp(grammar.repository['on-line'].begin);
  for (const line of ['    hook define WORD', '    hook line LINE', '    hook body BODY']) {
    assert.ok(named.test(line), line);
    assert.ok(!c.test(line), line);
  }
  assert.ok(c.test('    hook define') && !named.test('    hook define'));
  assert.deepEqual(grammar.repository['named-hook-line'].patterns, [{ include: '#expression' }]);
  assert.ok(new RegExp(grammar.repository['words-line'].match).test('    words for NAMES in ITEMS'));
});

test('an answers line under a machine is coloured', () => {
  const answers = grammar.repository['machine-def'].patterns.find(p => p.match && p.match.includes('answers'));
  assert.ok(answers);
  for (const line of ['    answers int or float', '    answers and', '    answers +', '    answers SIGN']) assert.ok(new RegExp(answers.match).test(line), line);
});
