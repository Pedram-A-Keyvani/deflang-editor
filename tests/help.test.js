const test = require('node:test');
const assert = require('node:assert');
const lib = require('../lib');
const help = require('../help');

const text = `// a library

// the questions
machine[level 2, for SIGN in [>=, >]] A SIGN B
    given int, int gives bool
        return A SIGN B && dl_ok("x");
cshared
    /* whether it is fine */
    static bool dl_ok(const char *s) {
        return s != 0;
    }
flag shout
    words shout A0
    on define in c
        push(&self->word->literal, "x");`;
const index = lib.indexText('/nowhere/a.def', text);
const at = (line, word, from = 0) => help.explainAt(index, line, index.lines[line].indexOf(word, from), [index]);

test('the lines under cshared are C', () => {
  assert.ok(index.pythonLines.has(8));
  assert.deepStrictEqual(at(9, 'return'), { c: true });
});
test('the parts of a definition line', () => {
  assert.match(at(3, 'level').markdown, /lowest level first/);
  assert.match(at(3, '2,').markdown, /level 2[\s\S]*On this level: `A SIGN B`/);
  assert.match(at(3, 'for').markdown, /`A >= B`, `A > B`/);
  assert.match(at(3, 'A SIGN').markdown, /argument/);
  assert.match(at(3, 'SIGN B').markdown, /`>=`, `>`/);
});
test('names in C', () => {
  assert.match(at(5, 'A ').markdown, /argument of `A SIGN B`, here a `int`/);
  assert.match(at(5, 'dl_ok').markdown, /static bool dl_ok[\s\S]*whether it is fine/);
});
test('entry lines', () => {
  assert.match(at(12, 'words').markdown, /takes after its name/);
  for (const part of ['on', 'define', 'in', 'c']) {
    const found = help.explainAt(index, 13, index.lines[13].search(new RegExp('\\b' + part + '\\b')), [index]);
    assert.deepStrictEqual(found.solid, [[4, 6], [14, 16]]);
    assert.deepStrictEqual(found.dotted, [[7, 13], [17, 18]]);
  }
  assert.match(at(13, 'on').markdown, /on \.\.\. in/);
  assert.match(at(13, 'define').markdown, /when a word is defined/);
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
  assert.deepStrictEqual(help.cardOf(i, 0, 'A0 - A1'), { title: 'A - B', level: '3' });
  assert.deepStrictEqual(help.cardOf(i, 0, 'A0 + A1'), { title: 'A + B', level: '3' });
});

test('each form of the kernel is its own definition', () => {
  const i = lib.indexText('/nowhere/f.def', '// loops\nkernel each[level 0] for each ITEM in ITEMS : BODY\n\n// names\nkernel set[level 0] NAME is VALUE');
  const [hit] = lib.findDefinitions('a is b', 2, [i]);
  assert.strictEqual(hit.line, 4);
  assert.strictEqual(help.cardOf(i, hit.line, hit.pattern).title, 'NAME is VALUE');
  assert.strictEqual(lib.descriptionOf(i, hit.line), 'names');
});
