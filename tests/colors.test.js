const test = require('node:test');
const assert = require('node:assert');
const lib = require('../lib');

const text = `use lib/kernel as self

self["colors"] is a new table
self["colors"]["green"] is "32"
self["colors"]["white"] is "37"
self["backgrounds"] is a new table
self["backgrounds"]["blue"] is ";44"

def TEXT in (COLOR as written)
    TEXT

def TEXT in (COLOR as written) on (BACKGROUND as written)
    TEXT

def TEXT shouted
    TEXT

say "hi" in green
say "hi" in white on blue
say "hi" in orange
say "green" shouted`;
const index = lib.indexText('/nowhere/a.def', text);
const order = lib.defOrder(['/nowhere/a.def'], [index]);
const line = n => index.lines.findIndex(l => l.startsWith(n));

test('a word given to an argument is found with its phrase', () => {
  const at = line('say "hi" in green');
  const found = lib.argumentAt(index.lines[at], index.lines[at].indexOf('green'), [index], order);
  assert.strictEqual(found.name, 'COLOR');
  assert.strictEqual(found.written, true);
  assert.strictEqual(found.hit.text, 'def TEXT in (COLOR as written)');
});
test('the arguments of a def line', () => {
  assert.deepStrictEqual(lib.headerArguments('def TEXT in (COLOR as written) on BACKGROUND'),
    [{ name: 'TEXT', written: false }, { name: 'COLOR', written: true }, { name: 'BACKGROUND', written: false }]);
});
test('colors: the tables, and the words given to COLOR or BACKGROUND', () => {
  const found = lib.colorsIn(index, [index], order).map(c => `${index.lines[c.line].slice(0, 12)}|${c.name}|${c.color}`);
  assert.deepStrictEqual(found.sort(), [
    'say "hi" in |blue|#2472c8', // its code behind the text
    'say "hi" in |green|#0dbc79', // the terminal's green, by its code 32
    'say "hi" in |orange|#ffa500', // no table has it: the color of its name
    'say "hi" in |white|#e5e5e5',
    'self["backgr|blue|#2472c8',
    'self["colors|green|#0dbc79',
    'self["colors|white|#e5e5e5',
  ].sort());
});
test('codes', () => {
  assert.strictEqual(lib.colorOfCode('1;31'), '#cd3131');
  assert.strictEqual(lib.colorOfCode(';107'), '#e5e5e5');
});
test('hex colors', () => {
  const hex = lib.indexText('/nowhere/b.def', `// not "#123456" in a comment
page is "<p style='color: #0dbc79'>hi</p>"
dim is "#fff8"
text is "&#123; #include #12345 #abcdefg"`);
  const found = lib.colorsIn(hex, [hex], new Map()).map(c => `${c.line}|${c.name}|${c.color}|${c.alpha.toFixed(2)}`);
  assert.deepStrictEqual(found, ['1|#0dbc79|#0dbc79|1.00', '2|#fff8|#ffffff|0.53']);
});
test('a word is a whole argument up to the next phrase, however the line is grouped', () => {
  const t = lib.indexText('/nowhere/c.def', `def TEXT in (COLOR as written)
    TEXT

def ACTION when QUESTION
    ACTION

say "hi" in green when 1 > 0
say "hi" in light green`);
  // no order: the editor cannot tell which phrase binds looser
  const at = (n, w) => lib.argumentAt(t.lines[n], t.lines[n].indexOf(w), [t], new Map());
  assert.strictEqual(at(6, 'green').name, 'COLOR');
  assert.strictEqual(at(7, 'green'), null); // two words: `light green` is the argument
});
test('a bare word goes to the phrase that takes it as written', () => {
  const t = lib.indexText('/nowhere/d.def', `def TEXT in (COLOR as written) on (BACKGROUND as written)
    TEXT

def ACTION when QUESTION
    ACTION

say "hi" in red on white when 1 > 0`);
  const at = w => lib.argumentAt(t.lines[6], t.lines[6].indexOf(w), [t], new Map()).name;
  assert.deepStrictEqual([at('red'), at('white')], ['COLOR', 'BACKGROUND']);
});
test('a word right after the phrase is its argument as written, when nothing says where it ends', () => {
  // no def for `when` here: nothing ends the argument after green
  const t = lib.indexText('/nowhere/e.def', `def TEXT in (COLOR as written)
    TEXT

say "hi" in green when 1 > 0`);
  const found = lib.colorsIn(t, [t], new Map()).map(c => c.name);
  assert.deepStrictEqual(found, ['green']);
});
