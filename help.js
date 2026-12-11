// What the editor says about the parts of a library file that are not phrases: `use` lines, the
// brackets and arguments of a definition, entry lines, levels, and the C of a body.
'use strict';
const fs = require('fs');
const path = require('path');
const lib = require('./lib');

const NAME = /[A-Za-z_][A-Za-z_0-9]*|\d+(?:\.\d+)?/g;
const ARGUMENT = /^(A\d*|[A-Z][A-Z0-9_]+|[B-Z])$/;
// `beside naming machine[flags] phrase`, `language[flags] phrase`, `kernel set phrase`
const HEADER = /^((?:(?:beside|naming|looser|tighter)\s+)*)(def|machine|kernel\s+(?:set|choose|each|repeat|while|rule))(\[(?:[^\[\]]|\[[^\]]*\])*\])?\s+(.+?)\s*$/;

const HOOKS = {
  define: 'runs when a word is made with this entry, before its phrase is read. A language first, then the modifiers in front of it from the left, then a flag.',
  body: 'runs when the lines below a word are known. Only a language has it.',
  line: 'runs when a line that is this statement is read. Only a statement has it.',
};
// What a def-lang hook can say of the word it makes (`hook define WORD`) or of a statement's line
// (`hook line LINE`): `WORD["FACT"] is VALUE`, as ENTRIES.md of deflang-lib has it.
const FACTS = {
  level: 'how tightly the word binds, a number: a lower level is read first. `[a line]` to `[a product]` are 0 to 4, and `[level 4.5]` says another.',
  naming: 'true: the word takes a name, not a value, in its first place (`give weight`), and sets it.',
  blocks: 'true: the word runs the lines below it, or what follows the colon.',
  leftward: 'true: the word is read from the right, so `a - b - c` is `(a - b) - c`.',
  does: 'what makes the word: `def` (def-lang), `c` (C), or a form the compiler works out itself: `set`, `choose`, `each`, `repeat`, `while` or `rule`.',
  reads: 'what the lines below the header are: `nothing`, `words` (def-lang) or `versions` (`given` lines, each with its C).',
  literal: 'words in capitals that are part of the phrase: `add "NAMES" to WORD["literal"]`.',
  'one for each': 'the line once for each item, with NAMES written as that item: `"NAMES in [a b, c d]"`, as `[for ...]` says.',
  'shared c': 'true: the lines below the statement are C that every word of the library shares.',
  shares: 'true: `NAME is VALUE` after the statement makes a name that the words share.',
};

function wordUnder(text, column) {
  for (const m of text.matchAll(NAME)) if (m.index <= column && column <= m.index + m[0].length) return { word: m[0], start: m.index, end: m.index + m[0].length };
  return null;
}
const lineOf = (index, n) => `\n\n${path.basename(index.file)}:${n + 1}`;

// The line at no indentation that the line `n` is under (itself when it has none).
function headerAbove(index, n) {
  for (let i = n; i >= 0; i--) {
    const line = index.lines[i];
    if (line.trim() && !/^\s/.test(line) && !index.commentLines.has(i)) return i;
  }
  return -1;
}

// Whether line `n` is C, and what holds it: { kind: 'shared' | 'hook' | 'word', header, given }.
function cAt(index, n) {
  if (!/^\s/.test(index.lines[n])) return null;
  const header = headerAbove(index, n);
  if (header < 0) return null;
  const top = index.lines[header];
  if (/^cshared\s*$/.test(top)) return { kind: 'shared', header };
  const indent = /^\s*/.exec(index.lines[n])[0].length;
  if (indent < 8) return null;
  let over = n - 1;
  while (over > header && !(index.lines[over].trim() && /^\s*/.exec(index.lines[over])[0].length < 8)) over--;
  const opener = index.lines[over].trim();
  if (/^hook\s+(define|body|line)$/.test(opener)) return { kind: 'hook', header };
  const parsed = HEADER.exec(top);
  return parsed && parsed[2] === 'machine' && /^given\b/.test(opener) ? { kind: 'word', header, given: over } : null;
}

// What an `answers` line under a `machine` tells the compiler: the word under the cursor, read
// through a `[for NAME in ...]` family (`answers SIGN` is `answers +` and `answers -`).
const ANSWERS = {
  kinds: 'true exactly when its argument is one of these kinds; where the compiler knows the kinds, only the part of `X if QUESTION otherwise Y` that is chosen is in the app.',
  and: 'it joins two such questions: true when both are; the compiler answers it when it can answer them.',
  or: 'it joins two such questions: true when either is; the compiler answers it when it can answer them.',
  not: 'it turns such a question: true when it is false.',
  '+': "for two whole numbers it is C's `+` with a check for overflow. Where both are sure to be small (a number written in the line, or a count that only steps by one), the compiler writes C's own `+` with no check, and GCC can run a loop several bytes at a time.",
  '-': "for two whole numbers it is C's `-` with a check for overflow. Where both are sure to be small (a number written in the line, or a count that only steps by one), the compiler writes C's own `-` with no check, and GCC can run a loop several bytes at a time.",
};
function answersHelp(index, n, line, hit) {
  const said = line.trim().replace(/^answers\s+/, '');
  let top = n;
  while (top > 0 && /^\s/.test(index.lines[top])) top--;
  const header = headerOf(index.lines[top]) || { names: [], items: [] };
  const meant = header.names.includes(said) ? valuesOf(header, said) : [said];
  const one = word => ANSWERS[word] ? `\`answers ${word}\`: ${ANSWERS[word]}` : KINDS_ANSWERED.test(said) ? `\`answers ${said}\`: ${ANSWERS.kinds}` : null;
  const told = [...new Set(meant.map(one).filter(Boolean))];
  if (hit && hit.word !== 'answers' && told.length) return { markdown: (header.names.includes(said) ? `**${said}** stands for ${meant.map(v => '`' + v + '`').join(', ')}.\n\n` : '') + told.join('\n\n') };
  return { markdown: '**answers**: what the compiler may work out about this word itself. `answers int or float`: a question about the kind of its argument; `answers and`, `or`, `not`: it joins or turns such questions; `answers +`, `answers -`: for whole numbers it is C\'s `+` or `-`.' + (told.length ? '\n\n' + told.join('\n\n') : '') };
}
const KINDS_ANSWERED = /^(nothing|bool|int|float|text|list|table)(\s+or\s+(nothing|bool|int|float|text|list|table))*$/;

// The name of a def-lang hook: the word it makes, or the statement's line.
const hookName = (moment, name) => moment === 'line'
  ? `**${name}**: the line of this statement. \`${name}["shared c"] is true\` or \`${name}["shares"] is true\` says what the compiler does with it.`
  : `**${name}**: the word being made. \`${name}["FACT"] is VALUE\` sets one of its facts: ${Object.keys(FACTS).filter(f => !['shared c', 'shares'].includes(f)).map(f => '`' + f + '`').join(', ')}.`;

// A fact a def-lang hook sets: `WORD["does"] is "def"`, `add "NAMES" to WORD["literal"]`; null elsewhere.
function factAt(index, n, line, column) {
  let over = n - 1;
  const indent = /^\s*/.exec(line)[0].length;
  while (over >= 0 && !(index.lines[over].trim() && /^\s*/.exec(index.lines[over])[0].length < indent)) over--;
  const hook = over >= 0 && /^\s+hook\s+(define|body|line)\s+([A-Z][A-Za-z0-9_]*)\s*$/.exec(index.lines[over]);
  if (!hook) return null;
  for (const m of line.matchAll(new RegExp('\\b' + hook[2] + '\\["([^"]+)"\\]', 'g'))) {
    if (column < m.index || column >= m.index + m[0].length) continue;
    const said = FACTS[m[1]];
    return { markdown: said ? `**${m[1]}**: ${said}` : `**${m[1]}**: not a fact the compiler knows. A hook that sets it runs while compiling, so its file needs \`use kernel\`.`, start: m.index, end: m.index + m[0].length };
  }
  if (column >= line.indexOf(hook[2]) && line.slice(column).startsWith(hook[2])) return { markdown: hookName(hook[1], hook[2]) };
  // a name of `words`: what it took is written in its place, in a text too
  let words = over - 1;
  while (words >= 0 && /^\s/.test(index.lines[words]) && !/^\s+words\s/.test(index.lines[words])) words--;
  const taken = words >= 0 && /^\s+words\s+(.+?)\s*$/.exec(index.lines[words]);
  if (!taken) return null;
  for (const m of line.matchAll(/[A-Z][A-Z0-9_]*/g)) {
    if (column < m.index || column >= m.index + m[0].length || m[0] === hook[2] || !taken[1].split(/\s+/).includes(m[0])) continue;
    return { markdown: `**${m[0]}**: what \`${m[0]}\` took in \`words ${taken[1]}\`, written in here, in a text too.`, start: m.index, end: m.index + m[0].length, target: { file: index.file, line: words } };
  }
  return null;
}

// What a definition header says: its phrase, arguments, and `for NAME in [...]` families.
function headerOf(line) {
  const m = HEADER.exec(line);
  if (!m) return null;
  const flags = m[3] || '';
  const family = /\bfor\s+([\w ]+?)\s+in\s+\[([^\]]*)\]/.exec(flags);
  const literal = /\bliteral\s+([^,\]]+)/.exec(flags);
  const names = family ? family[1].trim().split(/\s+/) : [];
  const items = family ? family[2].split(',').map(item => item.trim().split(/\s+/)) : [];
  const fixed = new Set(literal ? literal[1].trim().split(/\s+/) : []);
  const phrase = m[4];
  return { phrase, flags, names, items, literal: fixed, from: line.lastIndexOf(phrase),
    arguments: (phrase.match(NAME) || []).filter(w => ARGUMENT.test(w) && !fixed.has(w) && !names.includes(w)) };
}
const valuesOf = (header, name) => header.items.map(item => item[header.names.indexOf(name)]).filter(Boolean);
const family = (header, name) => `**${name}** stands for ${valuesOf(header, name).map(v => '`' + v + '`').join(', ')}, one word for each, in the phrase and the body.`;

// How a definition is shown where it is used: the phrase as it is written there, and its level.
// `pattern` says which one of a `for` family was found. null: not a definition of the C compiler.
function cardOf(index, line, pattern) {
  const header = headerOf(index.lines[line] || '');
  if (!header) return null;
  let first = line; // the flags are on the first phrase of a body
  while (first > 0 && headerOf(index.lines[first - 1])) first--;
  const level = tierOf(headerOf(index.lines[first]).flags);
  const own = text => text.split(/\s+/).filter(word => !/^(A\d*|[A-Z][A-Z0-9_]*)$/.test(word)).join(' ');
  const made = header.items.map(item => header.names.reduce((text, name, i) => text.replace(new RegExp('\\b' + name + '\\b', 'g'), () => item[i] || name), header.phrase));
  return { title: made.find(text => pattern !== undefined && own(text) === own(pattern)) || made[0] || header.phrase, level };
}

// What a word is read as, from the loosest to the tightest; a word that says none is a phrase.
const TIERS = {
  'a line': 'a whole line: `NAME is VALUE`, `for each ITEM in ITEMS`, `ACTION when QUESTION`.',
  'a step': 'what a line does or joins: `say`, `give`, `fail with`, `VALUE if QUESTION otherwise OTHER`, `both`, `either`, `not`, text next to text.',
  'a question': 'questions and lookups: `=`, `<`, `contains`, `is between`, `has`, `at`, `rounded`.',
  'a sum': '`+` and `-`.',
  'a product': '`*` and `/`.',
};
const TIER_NAMES = Object.keys(TIERS);
// `a sum` from `[a sum, ...]` or `[level 3]`; `level 4.5`; `a phrase` when the flags say none
function tierOf(flags) {
  const named = new RegExp('[\\[,]\\s*(' + TIER_NAMES.join('|') + ')\\s*[,\\]]').exec(flags || '');
  if (named) return named[1];
  const level = /[\[,]\s*level\s+([\d.]+)/.exec(flags || '');
  return !level ? 'a phrase' : TIER_NAMES[Number(level[1])] || `level ${level[1]}`;
}

// The declaration of a C name in `lines`: { line, text, comment }.
function cDeclaration(lines, name, from = 0, to = lines.length) {
  const n = '\\b' + name + '\\b';
  const patterns = [
    new RegExp('^\\s*#\\s*define\\s+' + name + '\\b'),
    new RegExp('^\\s*(?:static\\s+|extern\\s+|inline\\s+|_Noreturn\\s+|const\\s+)*[A-Za-z_]\\w*(?:\\s+|\\s*\\*+\\s*)' + name + '\\s*\\('),
    new RegExp('^\\s*typedef\\b.*' + n + '\\s*;'),
    new RegExp('^\\s*\\}\\s*' + name + '\\s*;'),
    new RegExp('^\\s*typedef\\s+struct\\s+' + name + '\\b'),
    new RegExp('^\\s*struct\\s+' + name + '\\s*\\{'),
    new RegExp('^\\s*(?:typedef\\s+)?enum\\s*\\{.*' + n),
    new RegExp('^\\s*(?:static\\s+|extern\\s+|const\\s+)+[\\w ]+?[ *]' + name + '\\s*[;=\\[,]'),
    new RegExp('^extern\\b.*' + n),
  ];
  for (const pattern of patterns) {
    for (let i = from; i < to; i++) {
      // `return f(x)` and `else f(x)` call f; they declare nothing
      if (!pattern.test(lines[i]) || /^\s*(return|else|case|goto|sizeof)\b/.test(lines[i])) continue;
      let start = i;
      if (/^\s*\}/.test(lines[i])) while (start > from && !/\b(typedef|struct)\b/.test(lines[start])) start--;
      const above = [];
      let j = start - 1;
      if (j >= from && /\*\/\s*$/.test(lines[j]) && /^\s*\/?\*/.test(lines[j])) {
        for (; j >= from; j--) { above.unshift(lines[j]); if (/\/\*/.test(lines[j])) break; }
      } else for (; j >= from && /^\s*\/\//.test(lines[j]); j--) above.unshift(lines[j]);
      const trailing = /\/\*.*?\*\/|\/\/.*$/.exec(lines[i]);
      const comment = [...above, trailing ? trailing[0] : ''].join('\n')
        .replace(/\/\*|\*\/|\/\//g, '').split('\n').map(l => l.replace(/^\s*\*?\s*/, '')).join(' ').trim();
      let text = lines[i].replace(/\s*(\/\*.*?\*\/|\/\/.*)\s*$/, '').trim().replace(/\s*\{$/, '');
      if (text.length > 200) text = text.slice(0, 200) + ' …';
      return { line: i, text, comment };
    }
  }
  return null;
}

// The runtime's and the kernel's headers, from the deflang-c folder near the file.
function headersFor(file, folders = []) {
  const roots = [...folders];
  for (const start of [file, ...lib.compilerLibraryFolders(file)]) {
    for (let d = path.dirname(start); ; d = path.dirname(d)) {
      roots.push(path.join(d, 'deflang-c'));
      if (path.dirname(d) === d) break;
    }
  }
  const root = roots.find(r => fs.existsSync(path.join(r, 'runtime', 'dl.h')));
  return root ? { runtime: path.join(root, 'runtime', 'dl.h'), kernel: path.join(root, 'src', 'deflang.h') } : {};
}
const linesOf = file => { try { return fs.readFileSync(file, 'utf8').split(/\r?\n/); } catch { return []; } };

// What a word is read as, with some of the phrases the libraries put there.
function levelHelp(tier, all) {
  const examples = [];
  for (const index of all) for (const line of index.lines) {
    const header = headerOf(line);
    if (header && header.flags && tierOf(header.flags) === tier) examples.push('`' + header.phrase + '`');
  }
  const order = 'From the loosest to the tightest, a line is read as a line, a step, a question, a sum, a product, and last a phrase: a word that says none of these. The loosest splits a line first.';
  return { markdown: `**${tier}**: ${TIERS[tier] ? 'read as ' + TIERS[tier] : 'a place between the named ones; a lower level is read first.'}\n\n${order}` +
    (examples.length ? `\n\nRead so: ${[...new Set(examples)].slice(0, 6).join(', ')}` : '') };
}

// The first comment of a library file, before its first definition.
function libraryHelp(index) {
  const found = [];
  for (let n = 0; n < index.lines.length; n++) {
    if (index.commentLines.has(n)) found.push(index.lines[n].replace(/^\s*\/\/ ?/, ''));
    else if (found.length || !/^(use\s.*)?$/.test(index.lines[n])) break;
  }
  return found.join('\n').trim();
}

const USE_FORMS = {
  library: '`use FILE`: the lines of this file are read with the words and entries of FILE. What FILE itself uses does not come with them.',
  name: '`use NAME from FILE`: takes the `shared` name NAME of FILE. It brings no words.',
  renamed: '`use NAME as OTHER from FILE`: takes the `shared` name NAME of FILE, called OTHER here. It brings no words.',
  kernel: '`use kernel`: this file reaches the kernel as `kernel[...]`. It is for this file only.',
  kernelAs: '`use kernel as NAME`: this file reaches the kernel as `NAME[...]`. It is for this file only.',
};

function useLine(index, n, hit, all) {
  const line = index.lines[n].replace(/\s*\/\/.*$/, '');
  const renamed = /^use\s+(\w+)\s+as\s+(\w+)\s+from\s+(\S+)\s*$/.exec(line);
  const taken = /^use\s+(\w+)\s+from\s+(\S+)\s*$/.exec(line);
  const kernel = /^use\s+kernel(?:\s+as\s+(\w+))?\s*$/.exec(line);
  const form = renamed ? 'renamed' : taken ? 'name' : kernel ? (kernel[1] ? 'kernelAs' : 'kernel') : 'library';
  const { word, start } = hit;
  if (start === 0 && word === 'use' || (renamed || taken) && (word === 'from' || word === 'as') || kernel && word === 'as') return { markdown: `**${word}**: ${USE_FORMS[form]}` };
  if (kernel) return { markdown: `**${word}**: ${USE_FORMS[form]}` };
  const from = (renamed && renamed[3]) || (taken && taken[2]);
  const library = from || line.replace(/^use\s+/, '').trim();
  const file = lib.resolveImport(library, index.file);
  const other = file && (all.find(i => i.file === file) || lib.indexText(file, linesOf(file).join('\n')));
  const at = line.indexOf(library, 4);
  if (other && start >= at && start < at + library.length) {
    const help = libraryHelp(other);
    return { start: at, end: at + library.length, target: { file, line: 0 },
      markdown: `**${library}**: the library ${path.basename(file)}.` + (help ? `\n\n${help}` : '') + (from ? '' : `\n\n${USE_FORMS.library}`) };
  }
  const name = (renamed && renamed[1]) || (taken && taken[1]);
  if (name && other) {
    const declared = other.lines.findIndex(l => new RegExp('^shared\\s+' + name + '\\s+is\\s').test(l));
    const isNew = renamed && word === renamed[2] && start > line.indexOf(' as ');
    return { markdown: (isNew ? `**${word}**: what this file calls \`${name}\` of ${from}.` : `**${word}**: a shared name of ${from}.`) +
      (declared < 0 ? '' : `\n\n\`${other.lines[declared].trim()}\``), target: declared < 0 ? undefined : { file, line: declared } };
  }
  return null;
}

// The flags in brackets on a definition line.
function bracket(header, hit, line, column, all) {
  const { word, start } = hit;
  const level = /\blevel\s+(\d+(?:\.\d+)?)/.exec(line);
  if (level && start >= level.index && start < level.index + level[0].length) return { ...levelHelp(tierOf('[' + level[0] + ']'), all), start: word === 'level' ? start : level.index + level[0].length - level[1].length, end: word === 'level' ? hit.end : level.index + level[0].length };
  const named = new RegExp('\\b(' + TIER_NAMES.join('|') + ')\\b').exec(line.slice(0, header.from));
  if (named && start >= named.index && start < named.index + named[0].length) return { ...levelHelp(named[1], all), start: named.index, end: named.index + named[0].length };
  if (word === 'literal') return { markdown: '**literal**: the words after it are part of the phrase, though they are in capitals.' };
  const made = header.items.map(item => '`' + header.names.reduce((t, name, i) => t.replace(new RegExp('\\b' + name + '\\b', 'g'), () => item[i] || name), header.phrase) + '`');
  if (word === 'for' || word === 'in' && header.names.length) return { markdown: `**for ${header.names.join(' ')} in [...]**: makes one word for each item: ${made.join(', ')}.` };
  if (header.names.includes(word)) return { markdown: family(header, word) };
  if (header.literal.has(word)) return { markdown: `**${word}**: part of the phrase, as \`literal\` says.` };
  return null;
}

// A name in the C of a library: an argument, a helper, or the runtime's or kernel's.
function cName(index, n, hit, c, all, headers) {
  const { word } = hit;
  const line = index.lines[n];
  const member = /(->|\.)$/.test(line.slice(0, hit.start));
  if (c.kind === 'word' && !member) {
    const header = headerOf(index.lines[c.header]);
    if (header && header.names.includes(word)) return { markdown: family(header, word) };
    if (header && header.arguments.includes(word)) {
      const given = /^\s*given\s+(.*?)(?:,?\s*gives\b|$)/.exec(index.lines[c.given]);
      const kinds = given ? given[1].split(',').map(k => k.trim()) : [];
      const numbered = /^A(\d+)$/.exec(word);
      const kind = kinds[numbered ? Number(numbered[1]) : header.arguments.indexOf(word)];
      return { markdown: `**${word}**: argument of \`${header.phrase}\`${kind && kind !== 'nothing' ? `, here a \`${kind}\`` : ''}.`, target: { file: index.file, line: c.header } };
    }
    if (word === 'where') return { markdown: '**where**: the line of the program that is running, to give to `dl_error`.' };
  }
  if (c.kind === 'hook' && word === 'self' && headers.kernel) {
    const lines = linesOf(headers.kernel);
    const found = cDeclaration(lines, 'Hook');
    return { markdown: '**self**: the `Hook`: what this hook was called for (`self->line`, `self->word`, `self->program`, `self->args`).', target: found && { file: headers.kernel, line: found.line } };
  }
  if (member) {
    if (c.kind !== 'hook' || !headers.kernel) return null;
    const owner = /(\w+)\s*->\s*$/.exec(line.slice(0, hit.start));
    const struct = owner && { self: 'Hook', word: 'Word', program: 'Program', line: 'Line', level: 'Level', global: 'Global', version: 'Version' }[owner[1]];
    if (!struct) return null;
    const lines = linesOf(headers.kernel);
    let end = lines.findIndex(l => new RegExp('^\\}\\s*' + struct + '\\s*;').test(l));
    let start = end;
    while (start > 0 && !/^(typedef\s+)?struct\b/.test(lines[start])) start--;
    if (end < 0) {
      start = lines.findIndex(l => new RegExp('^(typedef\\s+)?struct\\s+' + struct + '\\b.*\\{').test(l));
      end = lines.findIndex((l, i) => i > start && /^\}/.test(l));
    }
    for (let i = start; i >= 0 && i <= end; i++) {
      if (!new RegExp('\\b' + word + '\\b\\s*(,|;|\\[)').test(lines[i].replace(/\/\*.*?\*\//g, ''))) continue;
      const comment = /\/\*\s*(.*?)\s*(\*\/|$)/.exec(lines[i]);
      return { markdown: '```c\n' + lines[i].replace(/\s*\/\*.*$/, '').trim() + '\n```\n\nA field of `' + struct + '`.' + (comment ? ' ' + comment[1] : ''), target: { file: headers.kernel, line: i } };
    }
    return null;
  }
  const places = [];
  if (c.kind === 'word') places.push({ file: index.file, lines: index.lines, from: c.given + 1, to: n + 1 });
  for (const other of [index, ...all.filter(i => i !== index)]) {
    other.lines.forEach((l, i) => {
      if (!/^cshared\s*$/.test(l)) return;
      let to = i + 1;
      while (to < other.lines.length && !/^[^\s/]/.test(other.lines[to])) to++;
      places.push({ file: other.file, lines: other.lines, from: i + 1, to });
    });
  }
  for (const file of [headers.runtime, c.kind === 'hook' && headers.kernel].filter(Boolean)) places.push({ file, lines: linesOf(file) });
  for (const place of places) {
    const found = cDeclaration(place.lines, word, place.from, place.to);
    if (found) return { markdown: '```c\n' + found.text + '\n```\n\n' + (found.comment ? found.comment + '\n\n' : '') + `${path.basename(place.file)}:${found.line + 1}`, target: { file: place.file, line: found.line } };
  }
  return null;
}

// The lines of a library that are patterns of their own: their own words are `S`, what fills them
// `D`; `V` is a value, filled too but read by itself.
const LINES = [
  [/^(use)\s+(kernel)(?:\s+(as)\s+(\w+))?\s*$/d, 'SSSD'],
  [/^(use)\s+(\w+)\s+(as)\s+(\w+)\s+(from)\s+(\S+)\s*$/d, 'SDSDSD'],
  [/^(use)\s+(\w+)\s+(from)\s+(\S+)\s*$/d, 'SDSD'],
  [/^(use)\s+(\S+)\s*$/d, 'SD'],
  [/^\s+(hook)\s+(define|body|line)\s*$/d, 'SS'],
  [/^\s+(hook)\s+(define|body|line)\s+([A-Z][A-Za-z0-9_]*)\s*$/d, 'SSD'],
  [/^\s+(words)\s+(.+?)\s*$/d, 'SD'],
  [/^\s*(shared)\s+(?!is\b)(\w+)\s+(is)\s+(.+?)\s*$/d, 'SDSV'],
  [/^(language|flag|modifier|statement)\s+(.+?)\s*$/d, 'SD'],
];

// The pattern that the place under the cursor is part of: { solid, dotted }, or null.
function shapeAt(index, n, column) {
  const line = index.lines[n];
  if (line === undefined || lib.isComment(index, n) || cAt(index, n)) return null;
  const on = ([start, end]) => start <= column && column < end;
  const shape = (parts, values = []) => parts.solid.some(on) || parts.dotted.some(span => !values.includes(span) && on(span)) ? parts : null;
  // what follows `words` is a pattern inside the pattern: `for NAMES in ITEMS`, filled by NAMES and ITEMS
  const taken = /^(\s+words\s+)(.+?)\s*$/.exec(line);
  if (taken && column >= taken[1].length) {
    const inner = { solid: [], dotted: [] };
    for (const m of taken[2].matchAll(/\S+/g)) {
      const from = taken[1].length + m.index;
      inner[ARGUMENT.test(m[0]) ? 'dotted' : 'solid'].push([from, from + m[0].length]);
    }
    return shape(inner);
  }
  for (const [pattern, roles] of LINES) {
    const m = pattern.exec(line);
    if (!m) continue;
    const parts = { solid: [], dotted: [] }, values = [];
    [...roles].forEach((role, i) => {
      const span = m.indices[i + 1];
      if (!span) return;
      parts[role === 'S' ? 'solid' : 'dotted'].push(span);
      if (role === 'V') values.push(span);
    });
    return shape(parts, values);
  }
  const words = (from, to, which) => [...line.slice(from, to).matchAll(/[^\s,\[\]()]+/g)].map(m => ({ word: m[0], span: [from + m.index, from + m.index + m[0].length], solid: which(m[0]) }));
  const split = list => ({ solid: list.filter(w => w.solid).map(w => w.span), dotted: list.filter(w => !w.solid).map(w => w.span) });
  const given = /^\s+(given|answers)\b/.exec(line);
  if (given) return shape(split(words(0, line.length, w => ['given', 'gives', 'or', 'answers'].includes(w))));
  const written = /\(\s*(\w+)\s+(as)\s+(written)\s*\)/d.exec(line);
  if (written) {
    const parts = shape({ solid: [written.indices[2], written.indices[3]], dotted: [written.indices[1]] });
    if (parts) return parts;
  }
  const header = headerOf(line);
  if (!header) return null;
  // each flag in the brackets is a pattern: `level ...`, `literal ...`, `for ... in [...]`
  const open = line.indexOf('[');
  if (open >= 0 && column > open && column < header.from) {
    for (const m of line.slice(0, header.from).matchAll(/\b(?:(for)\s+([\w ]+?)\s+(in)\s+(\[[^\]]*\])|(level|literal)\s+([^,\]]+)|(a (?:line|step|question|sum|product))\b)/dg)) {
      const i = m.indices;
      const parts = m[1] ? { solid: [i[1], i[3]], dotted: [i[2], i[4]] } : m[7] ? { solid: [i[7]], dotted: [] } : { solid: [i[5]], dotted: [i[6]] };
      if (column >= m.index && column < m.index + m[0].length) return shape(parts);
    }
    return null;
  }
  // the phrase being defined: on one of its arguments (its own words are looked up as a phrase)
  if (column < header.from) return null;
  const phrase = split(words(header.from, line.length, w => !header.arguments.includes(w) && !header.names.includes(w)));
  return phrase.dotted.some(on) ? phrase : null;
}

// What is under the cursor: { markdown, start, end, target?, solid, dotted }, or { c: true } for
// C with nothing to say, or null to leave it to the phrase and variable lookup.
function explainAt(index, n, column, all, headers = {}) {
  const found = wordsAt(index, n, column, all, headers);
  const shape = found && !found.c && shapeAt(index, n, column);
  return shape ? { ...found, ...shape } : found;
}

function wordsAt(index, n, column, all, headers) {
  const line = index.lines[n];
  if (line === undefined || lib.isComment(index, n)) return null;
  const hit = wordUnder(line, column);
  const c = cAt(index, n);
  const comment = line.search(/\/\/|\/\*/);
  // (a quote in a C character, '"', opens nothing)
  const quoted = (line.slice(0, column).replace(/'(\\.|[^'\\])'/g, '').match(/(?<!\\)"/g) || []).length % 2 === 1;
  const answer = (found, from = hit, dotted = false) => {
    if (!found) return null;
    const start = found.start !== undefined ? found.start : from.start;
    const end = found.end !== undefined ? found.end : from.end;
    return { ...found, start, end, solid: dotted ? [] : [[start, end]], dotted: dotted ? [[start, end]] : [] };
  };
  if (c) return hit && !quoted && !(comment >= 0 && column >= comment) && answer(cName(index, n, hit, c, all, headers)) || { c: true };
  const sign = /^(\s+answers\s+)([+-])\s*$/.exec(line);
  if (sign && column >= sign[1].length && column <= sign[1].length + 1)
    return answer({ ...answersHelp(index, n, line, { word: sign[2] }), start: sign[1].length, end: sign[1].length + 1 }, { start: sign[1].length, end: sign[1].length + 1 });
  if (!hit || comment >= 0 && column >= comment) return null;
  const fact = /^\s/.test(line) && factAt(index, n, line, column);
  if (fact) return answer(fact, hit);
  if (quoted) return null;
  const { word, start } = hit;

  if (/^use\s/.test(line)) return answer(useLine(index, n, hit, all));

  // `answers ...` under a `machine`: what the compiler may work out about the question
  if (/^\s+answers\s/.test(line)) return answer(answersHelp(index, n, line, hit));
  // the kernel's tables, under the name the file's `use kernel` gives it
  const kernel = index.lines.map(l => /^use\s+kernel(?:\s+as\s+(\w+))?\s*$/.exec(l)).find(Boolean);
  if (kernel && word === (kernel[1] || 'kernel') && line[hit.end] === '[') return answer({ markdown: `**${word}**: the kernel's tables, such as \`${word}["units"]["km"]\`. The name comes from this file's \`use kernel\`.` });
  const written = /\(\s*(\w+)\s+(as\s+written)\s*\)/.exec(line);
  if (written && start >= written.index && (word === 'as' || word === 'written')) {
    return answer({ markdown: `**as written**: ${written[1]} is given what is written there, not its value.`,
      start: line.indexOf(written[2], written.index), end: line.indexOf(written[2], written.index) + written[2].length });
  }

  const header = headerOf(line);
  if (header) {
    if (start < header.from && line.slice(0, start).includes('[')) return answer(bracket(header, hit, line, column, all), hit, header.names.includes(word));
    if (start >= header.from) {
      if (header.names.includes(word)) return answer({ markdown: family(header, word) }, hit, true);
      if (header.arguments.includes(word)) return answer({ markdown: `**${word}**: an argument. A word in capitals takes what is written in its place.` }, hit, true);
    }
    return null;
  }
  const declared = /^language\s+kernel\s+(\w+)$/.exec(line);
  if (declared) {
    if (start === 0) return answer({ markdown: `**language**: ${lib.KEY_HELP.language.replace(/^\*\*language\*\*: /, '').split('. ')[0]}.` });
    return answer({ markdown: word === 'kernel' ? '**kernel**: a form the compiler works out itself, because only a part of a line may run, or a name is set.'
      : `**kernel ${word}**: ${lib.COMPILER_HELP[word] ? lib.COMPILER_HELP[word].replace(/^`kernel \w+`: /, '') : ''}` });
  }
  const indent = /^\s*/.exec(line)[0].length;
  if (indent && /^\s+(words|hook)\s/.test(line) && /^(language|modifier|statement|flag)\b/.test(index.lines[headerAbove(index, n)] || '')) {
    const on = /^\s+hook\s+(define|body|line)(?:\s+([A-Z][A-Za-z0-9_]*))?\s*$/.exec(line);
    if (on) {
      const named = on[2] && start === line.lastIndexOf(on[2]);
      const said = named ? hookName(on[1], on[2])
        : start === line.indexOf(on[1], indent + 5) ? `**${word}**: ${HOOKS[word][0].toUpperCase()}${HOOKS[word].slice(1)}`
        : on[2] ? `**hook ${on[1]} ${on[2]}**: ${HOOKS[on[1]]} The def-lang below sets facts the compiler acts on, like \`${on[2]}["level"] is 2\`.`
        : `**hook ${on[1]}**: ${HOOKS[on[1]]} The C below runs while compiling, as the body of \`void hook(Hook *self)\`.`;
      return answer({ markdown: said }, hit, named);
    }
    if (word === 'words' && start === indent) return answer({ markdown: '**words**: how this entry is written after its name. Each name in capitals takes the words in its place, and the hooks use it by that name.' });
    if (ARGUMENT.test(word)) return answer({ markdown: `**${word}**: takes the words written in its place, up to the next word of the pattern. A def-lang hook writes them where it says \`${word}\`; C has them in \`self->args\`.` }, hit, true);
    return answer({ markdown: `**${word}**: written as it is.` });
  }
  if (indent) { // an argument in the body of a word
    const top = headerAbove(index, n);
    const owner = top >= 0 && headerOf(index.lines[top]);
    if (owner && owner.names.includes(word)) return answer({ markdown: family(owner, word) });
    if (owner && owner.arguments.includes(word)) return answer({ markdown: `**${word}**: argument of \`${owner.phrase}\`.`, target: { file: index.file, line: top } });
  }
  return null;
}

module.exports = { explainAt, shapeAt, cardOf, headersFor, cAt };
