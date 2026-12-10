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
  for (const [line, column, word] of [['machine A0 + A1', 2, 'machine'], ['naming machine A0 - A1', 2, 'naming'], ['naming machine A0 - A1', 10, 'machine'],
    ['naming machine give A0', 3, 'naming'], ['cshared', 3, 'cshared'], ['    given int, int, gives bool', 6, 'given'],
    ['    given int, int, gives bool', 22, 'gives'], ['kernel each for each A0 in A1 : A2', 2, 'kernel']])
    assert.equal((lib.compilerWordAt(line, column) || {}).word, word, line);
  for (const [line, column] of [['say beside', 6], ['def A0 given', 8], ['        return gives;', 11], ['cshared x', 3]])
    assert.equal(lib.compilerWordAt(line, column), null, line);
});

// every compiler word of every library file has help, and the C bodies have none
test('hover help covers every compiler word in the library files', { skip: !fs.existsSync(path.join(__dirname, '../../deflang-lib/languages/def.def')) }, () => {
  const folder = path.join(__dirname, '../../deflang-lib');
  const kinds = new Set(['value', 'int', 'float', 'text', 'list', 'table', 'bool', 'range', 'nothing']);
  let checked = 0;
  for (const file of lib.libraryFiles(folder)) {
    for (const [n, line] of fs.readFileSync(file, 'utf8').split('\n').entries()) {
      const where = `${file}:${n + 1}: ${line}`;
      const words = [...line.matchAll(/[A-Za-z_][A-Za-z_0-9]*/g)];
      const expect = [];
      if (/^(beside |naming )*(def|machine|use|kernel|cshared)\b/.test(line)) {
        const tokens = line.split(/[\s\[]+/);
        for (const w of tokens) { if (['beside', 'naming', 'def', 'machine', 'cshared', 'use', 'kernel'].includes(w)) expect.push(w); else break; }
        if (tokens.includes('kernel')) expect.push(tokens[tokens.indexOf('kernel') + 1]);
      } else if (/^ {4}given\b/.test(line)) {
        for (const m of words) if (['given', 'gives', 'or'].includes(m[0]) || kinds.has(m[0])) expect.push(m[0]);
      } else if (/^ {4}for \w+ in\b/.test(line)) expect.push('for', 'in');
      for (const w of expect) {
        const at = words.find(m => m[0] === w && !(w === 'in' && false));
        const found = lib.compilerWordAt(line, at.index + 1);
        assert.ok(found && found.word === w && lib.COMPILER_HELP[w], `no help for ${w} at ${where}`);
        checked++;
      }
      if (/^ {8}/.test(line)) for (const m of words) assert.equal(lib.compilerWordAt(line, m.index + 1), null, `help inside C at ${where}`);
    }
  }
  assert.ok(checked > 300, `only ${checked} words checked`);
});

test('every operator of the compiler library has a definition to jump to', { skip: !fs.existsSync(path.join(__dirname, '../../deflang-lib/languages/def.def')) }, () => {
  const dir = path.join(__dirname, '../../deflang-lib');
  const files = lib.libraryFiles(dir).map(f => [f, fs.readFileSync(f, 'utf8')]);
  const indexes = indexFiles(files);
  for (const op of ['+', '-', '*', '/', '=', '>=', '>', '<=', '<']) {
    const line = `x is a ${op} b`;
    const found = lib.findDefinitions(line, line.indexOf(` ${op} `) + 1, indexes);
    assert.ok(found.length, `no definition for ${op}`);
  }
});

test('the words a library declares are found from where they are written', { skip: !fs.existsSync(path.join(__dirname, '../../deflang-lib/languages/def.def')) }, () => {
  const dir = path.join(__dirname, '../../deflang-lib');
  const files = lib.libraryFiles(dir).map(f => [f, fs.readFileSync(f, 'utf8')]);
  const indexes = indexFiles(files);
  const at = (text, needle) => lib.entryWordAt(text, text.indexOf(needle) + 1, indexes);
  assert.equal(at('naming machine A0 - A1', 'naming').entry.name, 'naming');
  assert.equal(at('naming machine A0 - A1', 'machine').entry.name, 'machine');
  assert.equal(at('naming machine give A0', 'naming').entry.kind, 'modifier');
  assert.equal(at('kernel set A0 is A1', 'set').entry.name, 'kernel set');
  assert.equal(at('cshared', 'cshared').entry.kind, 'statement');
  assert.equal(at('    for OP in > <', 'for').entry.kind, 'flag');
  assert.equal(at('say A0', 'say'), null);
  assert.match(lib.entryDescription(indexes.find(i => i.file.endsWith('statements/cshared.def')), at('cshared', 'cshared').entry.line), /every word of the library shares/);
});

test('the C of an entry hook is not read as def-lang, and a named hook is', () => {
  const text = [
    'flag level', '    words level LEVEL', '    hook define WORD', '        WORD["level"] is LEVEL',
    'flag old', '    hook define', '        self->word->level = 2;',
    'statement cshared', '    hook line LINE', '        LINE["shared c"] is true', '',
  ].join('\n');
  const index = lib.indexText('/x/flags.def', text, lib.languageNames([text]));
  assert.ok(!index.pythonLines.has(3), 'hook define WORD: def-lang');
  assert.ok(index.pythonLines.has(6), 'hook define: C');
  assert.ok(!index.pythonLines.has(9), 'hook line LINE: def-lang');
});

test('the hooks of deflang-lib are def-lang', { skip: !fs.existsSync(path.join(__dirname, '../../deflang-lib/languages/def.def')) }, () => {
  let checked = 0;
  const folders = ['languages', 'modifiers', 'statements', 'flags'].map(name => path.join(__dirname, '../../deflang-lib', name));
  for (const file of lib.libraryFiles(path.join(__dirname, '../../deflang-lib')).filter(f => folders.includes(path.dirname(f)))) {
    const text = fs.readFileSync(file, 'utf8');
    const index = lib.indexText(file, text, lib.languageNames([text]));
    text.split('\n').forEach((line, n) => { if (/^ {8}\S/.test(line)) { assert.ok(!index.pythonLines.has(n), `${file} line ${n + 1} is def-lang`); checked++; } });
  }
  assert.ok(checked > 15, `only ${checked} lines checked`);
});

test('`use` finds the libraries of the packages an app lists', () => {
  const top = fs.mkdtempSync(path.join(require('os').tmpdir(), 'pkg-'));
  const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
    for (const file of ['math.def', 'flags/for.def', 'flags/level.def']) write(path.join(top, 'lib', file), '');
  write(path.join(top, 'cache', 'example.test', 'other@v1.0.0', 'package.txt'), 'needs example.test/lib v0.1.0 as lib\n');
  write(path.join(top, 'cache', 'example.test', 'other@v1.0.0', 'circle.def'), '');
  write(path.join(top, 'cache', 'example.test', 'lib@v0.1.0', 'math.def'), '');
  write(path.join(top, 'app', 'package.txt'), 'start app.def\nneeds example.test/lib v0.1.0 as lib\nneeds example.test/other v1.0.0 as other\nreplace example.test/lib => ../lib\n');
  write(path.join(top, 'app', 'package.sum'), 'example.test/other v1.0.0 abc\n');
  write(path.join(top, 'app', 'app.def'), '');
  write(path.join(top, 'app', 'parts', 'part.def'), '');
  write(path.join(top, 'app', 'flags', 'own.def'), '');
  const before = process.env.DEFLANG_PKG;
  process.env.DEFLANG_PKG = path.join(top, 'cache');
  const names = (name, from = 'app.def') => lib.resolveImports(name, path.join(top, 'app', from)).map(f => path.relative(top, f));
  assert.deepEqual(names('lib/math'), [path.join('lib', 'math.def')]);
  assert.deepEqual(names('example.test/lib/math'), []); // the address is not a name
  assert.deepEqual(names('lib/flags'), [path.join('lib', 'flags', 'for.def'), path.join('lib', 'flags', 'level.def')]);
  assert.deepEqual(names('lib'), [path.join('lib', 'math.def')]);
  assert.deepEqual(names('flags'), [path.join('app', 'flags', 'own.def')]);
  assert.deepEqual(names('lib/math', 'parts/part.def'), [path.join('lib', 'math.def')]);
  assert.deepEqual(names('other/circle'), [path.join('cache', 'example.test', 'other@v1.0.0', 'circle.def')]);
  // a package sees what its own package.txt lists
  const other = path.join(top, 'cache', 'example.test', 'other@v1.0.0', 'circle.def');
  assert.deepEqual(lib.resolveImports('lib/math', other).map(f => path.relative(top, f)), [path.join('cache', 'example.test', 'lib@v0.1.0', 'math.def')]);
  assert.deepEqual(lib.resolveImports('other/circle', path.join(top, 'lib', 'math.def')), []);
  if (before === undefined) delete process.env.DEFLANG_PKG; else process.env.DEFLANG_PKG = before;
  fs.rmSync(top, { recursive: true });
});

test('a {name} in a block of html leads to what fills it in', () => {
  const page = path.join(__dirname, 'page.def');
  const view = path.join(__dirname, 'home.def');
  const indexes = indexFiles([
    [page, 'html site page\n    <style>{style}</style>\n    <p>{visits}</p>\n    <p>{lost}</p>\n\ncss site style\n    a { color: red; }\n\ndef the whole page\n    page is site page with "{style}" replaced by site style\n    page\n'],
    [view, 'def the visit data\n    data is a new table\n    put visits in data at "visits"\n    data\n'],
  ]);
  const at = (name, file = page) => lib.resolveHtmlReference({ kind: 'field', value: name }, file, indexes).map(t => [path.basename(t.file), t.line, t.label]);
  assert.deepEqual(at('style'), [['page.def', 9, 'is replaced by']]);
  assert.deepEqual(at('visits'), [['home.def', 2, 'is put in the answer by']]);
  assert.deepEqual(at('lost'), []);
  assert.ok(lib.languageNames(['kernel["languages"]["css"] is "html"\n']).has('css'));
});

test('capital arguments and a family in brackets lead to their definition', { skip: !fs.existsSync(path.join(__dirname, '../../deflang-lib/languages/def.def')) }, () => {
  const file = path.join(__dirname, 'x.def');
  const indexes = indexFiles([[file, 'machine[for SIGN in [>=, <]] A SIGN B\n    given int, int, gives bool\n        return A SIGN B;\ndef PERCENT percent of WHOLE\n    PERCENT\n']]);
  for (const [line, needle, at] of [['x is a >= b', '>=', 0], ['x is a < b', '<', 0], ['say 5 percent of 80', 'percent', 3]]) {
    const found = lib.findDefinitions(line, line.indexOf(needle), indexes);
    assert.equal(found[0] && found[0].line, at, line);
  }
});

test('a literal word in capitals is part of the phrase', () => {
  const file = path.join(__dirname, 'x.def');
  const indexes = indexFiles([[file, 'def[literal HTML] VALUE as HTML\n    VALUE\n']]);
  assert.equal(lib.findDefinitions('say x as HTML', 'say x as HTML'.indexOf('HTML'), indexes).length, 1);
  assert.equal(lib.findDefinitions('say x as banana', 6, indexes).length, 0);
});

test('`use kernel as NAME` leads to the kernel library', () => {
    const file = path.join(__dirname, 'x.def');
    const index = lib.indexText(file, 'use kernel as self\n', lib.languageNames([]));
    assert.deepEqual(index.sequence[0], ['import', 'kernel']);
});

test('only the definitions the compiler says a file sees are offered', () => {
  const near = path.join(__dirname, 'near.def');
  const far = path.join(__dirname, 'far.def');
  const all = indexFiles([[near, 'def VALUE doubled\n    VALUE\ndef VALUE tripled\n    VALUE\n'], [far, 'def VALUE doubled\n    VALUE\n']]);
  const seen = lib.parseWords(`VALUE doubled\t${near}\t1\tvalues\n`);
  const kept = lib.keepSeen(all, all, seen);
  const hits = lib.findDefinitions('say 2 doubled', 8, kept);
  assert.deepEqual(hits.map(h => [h.file, h.line]), [[near, 0]]);
  assert.equal(lib.findDefinitions('say 2 tripled', 8, kept).length, 0);
});

test('the words of a package.txt line are told apart', () => {
  const at = (line, text) => { const w = lib.packageWordAt(line, line.indexOf(text) + 1); return w && [w.kind, w.value]; };
  assert.deepEqual(at('start website.def', 'start'), ['keyword', 'start']);
  assert.deepEqual(at('start website.def', 'website'), ['file', 'website.def']);
  const needs = 'needs github.com/a/shapes v1.2.0 as geo // note';
  assert.deepEqual(at(needs, 'github'), ['address', 'github.com/a/shapes']);
  assert.deepEqual(at(needs, 'v1'), ['version', 'v1.2.0']);
  assert.deepEqual(at(needs, 'geo'), ['name', 'geo']);
  assert.equal(at(needs, 'note'), null);
  const replace = 'replace github.com/a/shapes => ../shapes';
  assert.deepEqual(at(replace, '../shapes'), ['folder', '../shapes']);
  assert.deepEqual(at(replace, '=>'), ['keyword', '=>']);
  assert.equal(at('package github.com/a/shapes', 'github'), null);
});
