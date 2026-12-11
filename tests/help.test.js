const test = require('node:test');
const assert = require('node:assert');
const lib = require('../lib');
const help = require('../help');

const text = `// a library

// the questions
machine[a question, for SIGN in [>=, >]] A SIGN B
    given int, int gives bool
        return A SIGN B && dl_ok("x");
cshared
    /* whether it is fine */
    static bool dl_ok(const char *s) {
        return s != 0;
    }
flag shout
    words shout A0
    hook define
        push(&self->word->literal, "x");`;
const index = lib.indexText('/nowhere/a.def', text);
const at = (line, word, from = 0) => help.explainAt(index, line, index.lines[line].indexOf(word, from), [index]);

test('the lines under cshared are C', () => {
  assert.ok(index.pythonLines.has(8));
  assert.deepStrictEqual(at(9, 'return'), { c: true });
});
test('the parts of a definition line', () => {
  assert.match(at(3, 'question').markdown, /\*\*a question\*\*[\s\S]*loosest splits a line first[\s\S]*Read so: `A SIGN B`/);
  assert.match(at(3, 'for').markdown, /`A >= B`, `A > B`/);
  assert.match(at(3, 'A SIGN').markdown, /argument/);
  assert.match(at(3, 'SIGN B').markdown, /`>=`, `>`/);
});
test('names in C', () => {
  assert.match(at(5, 'A ').markdown, /argument of `A SIGN B`, here a `int`/);
  assert.match(at(5, 'dl_ok').markdown, /static bool dl_ok[\s\S]*whether it is fine/);
});
test('entry lines', () => {
  assert.match(at(12, 'words').markdown, /how this entry is written after its name/);
  for (const part of ['hook', 'define']) {
    const found = help.explainAt(index, 13, index.lines[13].search(new RegExp('\\b' + part + '\\b')), [index]);
    assert.deepStrictEqual(found.solid, [[4, 8], [9, 15]]);
    assert.deepStrictEqual(found.dotted, []);
  }
  assert.match(at(13, 'hook').markdown, /hook define\*\*:[\s\S]*The C below runs while compiling/);
  assert.match(at(13, 'define').markdown, /when a word is made/);
});
test('a hook in def-lang, and the facts it sets', () => {
  const i = lib.indexText('/nowhere/e.def', 'flag for\n    words for NAMES in ITEMS\n    hook define WORD\n        WORD["one for each"] is "NAMES in ITEMS"\n        WORD["colour"] is 2\nstatement cshared\n    hook line LINE\n        LINE["shared c"] is true');
  const on = (line, word) => help.explainAt(i, line, i.lines[line].indexOf(word), [i]);
  assert.ok(!i.pythonLines.has(3));
  assert.match(on(2, 'hook').markdown, /hook define WORD\*\*:[\s\S]*def-lang below sets facts/);
  assert.match(on(2, 'WORD').markdown, /the word being made/);
  assert.deepStrictEqual(on(2, 'WORD').dotted, [[16, 20]]);
  assert.match(on(3, 'one for').markdown, /\*\*one for each\*\*: the line once for each item/);
  assert.match(on(3, 'NAMES').markdown, /what `NAMES` took in `words for NAMES in ITEMS`/);
  assert.match(on(4, 'colour').markdown, /not a fact the compiler knows[\s\S]*use kernel/);
  assert.match(on(6, 'LINE').markdown, /the line of this statement/);
  assert.match(on(7, 'shared').markdown, /C that every word of the library shares/);
  assert.match(on(1, 'NAMES').markdown, /takes the words written in its place/);
});
test('a call is not a declaration', () => {
  const i = lib.indexText('/nowhere/b.def', 'machine f A\n    given int gives int\n        return dl_two(A);\ncshared\n    static int dl_two(int a) { return a; }');
  assert.match(help.explainAt(i, 2, i.lines[2].indexOf('dl_two'), [i]).markdown, /static int dl_two/);
});

test('every line that is a pattern underlines its words solid and what fills them dotted', () => {
  const shows = (line, column) => {
    const i = lib.indexText('/nowhere/c.def', line);
    const found = help.shapeAt(i, i.lines.length - 1, column === undefined ? i.lines[i.lines.length - 1].search(/\S/) : column);
    const texts = spans => spans.map(([a, b]) => i.lines[i.lines.length - 1].slice(a, b));
    return found && [texts(found.solid), texts(found.dotted)];
  };
  assert.deepStrictEqual(shows('use a_var as a_shared from a'), [['use', 'as', 'from'], ['a_var', 'a_shared', 'a']]);
  assert.deepStrictEqual(shows('use kernel as self'), [['use', 'kernel', 'as'], ['self']]);
  assert.deepStrictEqual(shows('shared total is 0'), [['shared', 'is'], ['total', '0']]);
  assert.deepStrictEqual(shows('flag for\n    words for A0 in A1'), [['words'], ['for A0 in A1']]);
  for (const part of ['for', 'A0', 'in', 'A1']) {
    assert.deepStrictEqual(shows('flag for\n    words for A0 in A1', '    words for A0 in A1'.indexOf(part)), [['for', 'in'], ['A0', 'A1']]);
  }
  assert.deepStrictEqual(shows('machine f A\n    given int, text gives int or float'), [['given', 'gives', 'or'], ['int', 'text', 'int', 'float']]);
  const header = 'machine[level 3, for SIGN in [+, -]] A SIGN B';
  assert.deepStrictEqual(shows(header, header.indexOf('for')), [['for', 'in'], ['SIGN', '[+, -]']]);
  assert.deepStrictEqual(shows(header, header.indexOf('level')), [['level'], ['3']]);
  assert.deepStrictEqual(shows(header, header.indexOf('A SIGN')), [[], ['A', 'SIGN', 'B']]);
  assert.deepStrictEqual(shows('def UNIT of (X as written)', 20), [['as', 'written'], ['X']]);
});

test('how the compiler reads a line is shown as it says', () => {
  const reading = lib.parseReading('1\t0-3\t4-9\t1\tsay VALUE\n1\t6-7\t4-5,8-9\t3\tA + B\n1\t=\tsay 2 + 3\tsay (2 + 3)\n');
  const found = lib.readingAt(reading, 0, '    say 2 + 3', 10);
  assert.deepStrictEqual([found.solid, found.dotted], [[[10, 11]], [[8, 9], [12, 13]]]);
  assert.deepStrictEqual([found.grouped, found.phrase], ['say (2 + 3)', 'A + B']);
  assert.strictEqual(lib.readingAt(reading, 0, 'changed since', 3), null);
});

test('a definition where it is used shows the phrase found, not its header', () => {
  const i = lib.indexText('/nowhere/d.def', 'machine[level 3, for SIGN CHECK in [+ add, - sub]] A SIGN B\n    given int, int gives int');
  assert.deepStrictEqual(help.cardOf(i, 0, 'A0 - A1'), { title: 'A - B', level: 'a sum' });
  assert.deepStrictEqual(help.cardOf(i, 0, 'A0 + A1'), { title: 'A + B', level: 'a sum' });
});

test('a card says what its word is read as', () => {
  const i = lib.indexText('/nowhere/t.def', 'def[a product] A times B\n    A * B\ndef[level 4.5] A to the B\n    A\ndef twice A\n    A * 2');
  assert.strictEqual(help.cardOf(i, 0).level, 'a product');
  assert.strictEqual(help.cardOf(i, 2).level, 'level 4.5');
  assert.strictEqual(help.cardOf(i, 4).level, 'a phrase');
  const on = help.explainAt(i, 2, i.lines[2].indexOf('level'), [i]);
  assert.match(on.markdown, /\*\*level 4\.5\*\*: a place between the named ones/);
});

test('each form of the kernel is its own definition', () => {
  const i = lib.indexText('/nowhere/f.def', '// loops\nkernel each[level 0] for each ITEM in ITEMS : BODY\n\n// names\nkernel set[level 0] NAME is VALUE');
  const [hit] = lib.findDefinitions('a is b', 2, [i]);
  assert.strictEqual(hit.line, 4);
  assert.strictEqual(help.cardOf(i, hit.line, hit.pattern).title, 'NAME is VALUE');
  assert.strictEqual(lib.descriptionOf(i, hit.line), 'names');
});

test('an answers line says what the compiler works out', () => {
  const i = lib.indexText('/nowhere/g.def', 'machine[level 3, for SIGN CHECK in [+ add, - sub]] A SIGN B\n    answers SIGN\n    given int, int, gives int\n        return A SIGN B;\nmachine A plus B\n    answers +\n    given int, int, gives int\n        return A + B;\nmachine VALUE is a number\n    answers int or float\n    given value, gives bool\n        return 1;');
  const on = (line, column) => help.explainAt(i, line, column, [i]);
  const sign = on(1, i.lines[1].indexOf('SIGN'));
  assert.match(sign.markdown, /\*\*SIGN\*\* stands for `\+`, `-`[\s\S]*`answers \+`: for two whole numbers it is C's `\+`[\s\S]*`answers -`/);
  assert.match(on(5, i.lines[5].indexOf('+')).markdown, /^`answers \+`: [\s\S]*no check/);
  assert.match(on(9, i.lines[9].indexOf('float')).markdown, /`answers int or float`: true exactly when its argument/);
  assert.match(on(9, i.lines[9].indexOf('answers')).markdown, /\*\*answers\*\*: what the compiler may work out/);
});
