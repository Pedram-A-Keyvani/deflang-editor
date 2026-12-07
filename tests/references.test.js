// Find All References: node --test tests/references.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const lib = require('../lib');

const indexFiles = files => {
  const languages = lib.languageNames(files.map(f => f[1]));
  return files.map(([file, text]) => lib.indexText(file, text, languages));
};
const places = refs => refs.map(r => `${path.basename(r.file)}:${r.line + 1}:${r.start}`);

test('a def: its definition and every use of its fixed words', () => {
  const indexes = indexFiles([
    ['main.def', ['use def/running', 'start the website with the settings in "settings.toml"'].join('\n')],
    ['def/running.def', [
      'def start the website with the settings in A0',
      '    say A0',
      '',
      '// Example: start the website with the settings in "settings.toml"',
    ].join('\n')],
  ]);
  const def = indexes[1].defs.find(d => d.pattern === 'start the website with the settings in A0');
  assert.deepEqual(places(lib.referencesForPhrase(def, indexes)), ['running.def:1:4', 'main.def:2:0']);
  // the range is the phrase, not its argument
  const ref = lib.referencesForPhrase(def, indexes).find(r => r.file === 'main.def');
  assert.equal('start the website with the settings in "settings.toml"'.slice(ref.start, ref.end),
    'start the website with the settings in');
});

test('two defs with almost the same name do not share references', () => {
  const indexes = indexFiles([
    ['main.def', [
      'def take the settings',
      '    say "first"',
      'def take the settings again',
      '    say "second"',
      'take the settings',
      'take the settings again',
      'take the settings, or if that fails, say "oops"',
    ].join('\n')],
  ]);
  const lines = def => lib.referencesForPhrase(def, indexes).map(r => r.line + 1);
  assert.deepEqual(lines(indexes[0].defs.find(d => d.pattern === 'take the settings')), [1, 5, 7]);
  assert.deepEqual(lines(indexes[0].defs.find(d => d.pattern === 'take the settings again')), [3, 6]);
});

test('a variable: where it gets its value and where it is used', () => {
  const indexes = indexFiles([
    ['main.def', ['shared port is 8000', 'say port', 'port is 9000', '// port is a comment'].join('\n')],
  ]);
  assert.deepEqual(places(lib.referencesForVariable('port', 'main.def', indexes)),
    ['main.def:1:7', 'main.def:2:4', 'main.def:3:0']);
});

test('an entry: its declaration and its uses', () => {
  const indexes = indexFiles([
    ['main.def', ['modifier shared', '    does in python', '        pass', '', 'shared port is 8000'].join('\n')],
  ]);
  assert.deepEqual(places(lib.referencesForWord('shared', indexes)), ['main.def:1:9', 'main.def:5:0']);
});

test('language adapter fields and Rust bodies are recognized', () => {
  const field = '    adapter adapter.py:RustBodyAdapter';
  assert.equal(lib.keyAt(field, 7).key, 'adapter');
  assert.match(lib.KEY_HELP.adapter, /body adapter/);
  assert.deepEqual([...lib.languageNames([
    'language rust\n    editor rust\n    adapter adapter.py:RustBodyAdapter',
  ])], ['python', 'rust']);

  const grammar = JSON.parse(fs.readFileSync(path.join(__dirname, '../syntaxes/def.tmLanguage.json'), 'utf8'));
  assert.ok(grammar.repository['rust-def']);
  assert.equal(require('../package.json').contributes.grammars[0].embeddedLanguages['meta.embedded.block.rust'], 'rust');
});

test('an HTML field: its uses and where it gets its value', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'def-lang-refs-'));
  try {
    const main = path.join(root, 'main.def');
    const view = path.join(root, 'view.def');
    const language = path.join(root, 'language.def');
    fs.writeFileSync(main, 'shared port is 8000\n');
    fs.writeFileSync(view, ['def html page A0', '    <p>{port}</p>', '    <p>{port} again</p>'].join('\n'));
    fs.writeFileSync(language, ['language html', '    does in python', '        pass'].join('\n'));
    const indexes = indexFiles([
      [main, fs.readFileSync(main, 'utf8')], [view, fs.readFileSync(view, 'utf8')],
      [language, fs.readFileSync(language, 'utf8')],
    ]);
    const refs = lib.referencesForHtml({ kind: 'field', value: 'port' }, view, indexes);
    assert.deepEqual(refs.map(r => `${path.basename(r.file)}:${r.line + 1}`).sort(),
      ['main.def:1', 'view.def:2', 'view.def:3']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('the words of the C compiler have help where they start a definition', () => {
  for (const [line, column, word] of [['ccode A0 + A1', 2, 'ccode'], ['beside ccode A0 - A1', 2, 'beside'], ['beside ccode A0 - A1', 10, 'ccode'],
    ['naming ccode give A0', 3, 'naming'], ['cshared', 3, 'cshared'], ['    given int, int, gives bool', 6, 'given'],
    ['    given int, int, gives bool', 22, 'gives'], ['kernel each for each A0 in A1 : A2', 2, 'kernel']])
    assert.equal((lib.compilerWordAt(line, column) || {}).word, word, line);
  for (const [line, column] of [['say beside', 6], ['def A0 given', 8], ['        return gives;', 11], ['cshared x', 3]])
    assert.equal(lib.compilerWordAt(line, column), null, line);
});
