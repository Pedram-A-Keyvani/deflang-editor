// What the editor says about the parts of a library file that are not phrases: `use` lines, the
// brackets and arguments of a definition, entry lines, levels, and the C of a body.
'use strict';
const fs = require('fs');
const path = require('path');
const lib = require('./lib');

const NAME = /[A-Za-z_][A-Za-z_0-9]*/g;
const ARGUMENT = /^(A\d*|[A-Z][A-Z0-9_]+|[B-Z])$/;
// `beside naming machine[flags] phrase`, `language[flags] phrase`, `kernel set phrase`
const HEADER = /^((?:(?:beside|naming|looser|tighter)\s+)*)(def|machine|kernel\s+(?:set|choose|each|repeat|while))(\[(?:[^\[\]]|\[[^\]]*\])*\])?\s+(.+?)\s*$/;

const HOOKS = {
  define: 'Runs when a word is defined with this entry, before its body is read. `self->word` is the word being made.',
  body: 'Runs to read the body of a word: the lines under its header, in `self->word->line->below`.',
  line: 'Runs for a line that is this statement. `self->line` is that line; set `self->declined` to leave it to be read as any other.',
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
  if (/^on\s+\w+\s+in\s+c$/.test(opener)) return { kind: 'hook', header };
  const parsed = HEADER.exec(top);
  return parsed && parsed[2] === 'machine' && /^given\b/.test(opener) ? { kind: 'word', header, given: over } : null;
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

// Every level, loosest first, as the `level` lines place them.
function levelsOf(all) {
  const files = [...all].sort((a, b) => (path.basename(b.file) === 'levels.def') - (path.basename(a.file) === 'levels.def'));
  const levels = [];
  for (const index of files) index.lines.forEach((line, n) => {
    const m = /^level\s+(\w+)(?:\s+(tighter|looser)\s+than\s+(\w+))?\s*(?:\/\/\s*(.*))?$/.exec(line);
    if (!m || m[1] === 'is' || levels.some(l => l.name === m[1])) return;
    const level = { name: m[1], file: index.file, line: n, holds: m[4] || '' };
    const other = levels.findIndex(l => l.name === m[3]);
    if (other < 0) levels.push(level); else levels.splice(m[2] === 'tighter' ? other + 1 : other, 0, level);
  });
  return levels;
}
function levelHelp(name, all) {
  const levels = levelsOf(all);
  const i = levels.findIndex(l => l.name === name);
  if (i < 0) return null;
  const level = levels[i];
  const beside = [levels[i - 1] && `tighter than \`${levels[i - 1].name}\``, levels[i + 1] && `looser than \`${levels[i + 1].name}\``].filter(Boolean);
  return { markdown: `**${name}**: level ${i + 1} of ${levels.length}, loosest first; ${beside.join(', ')}.` +
    (level.holds ? `\n\nHolds: ${level.holds}` : '') + `\n\n${path.basename(level.file)}:${level.line + 1}`, target: { file: level.file, line: level.line } };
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
  if (word === 'at' && /[\[,]\s*$/.test(line.slice(0, start))) return { markdown: '**at**: the level this word is on. Levels are read loosest first, so a line is split by a looser word first.' };
  if (/\bat\s+$/.test(line.slice(0, start))) return levelHelp(word, all);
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
  [/^\s+(on)\s+(\w+)\s+(in)\s+(c)\s*$/d, 'SDSD'],
  [/^\s+(words)\s+(.+?)\s*$/d, 'SD'],
  [/^(level)\s+(?!is\b)(\w+)(?:\s+(tighter|looser)\s+(than)\s+(\w+))?\s*(?:\/\/.*)?$/d, 'SDSSD'],
  [/^\s*(shared)\s+(?!is\b)(\w+)\s+(is)\s+(.+?)\s*$/d, 'SDSV'],
  [/^(language|flag|modifier|statement)\s+(.+?)\s*$/d, 'SD'],
];

// The pattern that the place under the cursor is part of: { solid, dotted }, or null.
function shapeAt(index, n, column) {
  const line = index.lines[n];
  if (line === undefined || lib.isComment(index, n) || cAt(index, n)) return null;
  const on = ([start, end]) => start <= column && column < end;
  const shape = (parts, values = []) => parts.solid.some(on) || parts.dotted.some(span => !values.includes(span) && on(span)) ? parts : null;
  // what follows `words` is a pattern inside the pattern: `for ... in ...`, filled by A0 and A1
  const taken = /^(\s+words\s+)(.+?)\s*$/.exec(line);
  if (taken && column >= taken[1].length) {
    const inner = { solid: [], dotted: [] };
    for (const m of taken[2].matchAll(/\S+/g)) {
      const from = taken[1].length + m.index;
      inner[/^A\d+$/.test(m[0]) ? 'dotted' : 'solid'].push([from, from + m[0].length]);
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
  // each flag in the brackets is a pattern: `at ...`, `literal ...`, `for ... in [...]`
  const open = line.indexOf('[');
  if (open >= 0 && column > open && column < header.from) {
    for (const m of line.slice(0, header.from).matchAll(/\b(?:(for)\s+([\w ]+?)\s+(in)\s+(\[[^\]]*\])|(at|literal)\s+([^,\]]+))/dg)) {
      const i = m.indices;
      const parts = m[1] ? { solid: [i[1], i[3]], dotted: [i[2], i[4]] } : { solid: [i[5]], dotted: [i[6]] };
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
  if (!hit || quoted || comment >= 0 && column >= comment) return null;
  const { word, start } = hit;

  if (/^use\s/.test(line)) return answer(useLine(index, n, hit, all));

  // `answers ...` under a `machine`: what the compiler may work out about the question
  if (/^\s+answers\s/.test(line)) return answer({ markdown: '**answers**: lets the compiler answer while compiling, when it knows the kinds. `answers int or float`: true exactly when A0 is one of those; `answers and`, `or`, `not`: it joins or turns such questions.' });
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
  const level = /^level\s+(\w+)(?:\s+(tighter|looser)\s+than\s+(\w+))?/.exec(line);
  if (level && level[1] !== 'is') {
    if (start === 0) return answer({ markdown: '**level**: names a level. `level A` is tighter than every level so far; `level A tighter than B` or `looser than B` puts it beside B. A word is put on it with `[at A]`.' });
    if (word === 'tighter' || word === 'looser' || word === 'than') return answer({ markdown: `**${word}**: where the level goes: a tighter level is read after a looser one, so its words hold together first.` });
    return answer(levelHelp(word, all));
  }
  const declared = /^language\s+kernel\s+(\w+)$/.exec(line);
  if (declared) {
    if (start === 0) return answer({ markdown: `**language**: ${lib.KEY_HELP.language.replace(/^\*\*language\*\*: /, '').split('. ')[0]}.` });
    return answer({ markdown: word === 'kernel' ? '**kernel**: a form the compiler works out itself, because only a part of a line may run, or a name is set.'
      : `**kernel ${word}**: ${lib.COMPILER_HELP[word] ? lib.COMPILER_HELP[word].replace(/^`kernel \w+`: /, '') : ''}` });
  }
  const indent = /^\s*/.exec(line)[0].length;
  if (indent && /^\s+(words|on)\s/.test(line) && /^(language|modifier|statement|flag)\b/.test(index.lines[headerAbove(index, n)] || '')) {
    const on = /^\s+on\s+(\w+)\s+in\s+(c)\s*$/.exec(line);
    if (on) {
      const said = start === line.indexOf(on[1], indent + 2) ? `**${word}**: ${HOOKS[word] || 'the moment the C below runs: `define`, `body` or `line`.'}`
        : start === line.trimEnd().length - 1 ? '**c**: the language of the lines below. The kernel accepts only `c` here.'
        : '**on ... in ...**: the lines below are code that the kernel runs while compiling: `on` the moment, `in` the language.';
      return answer({ markdown: said });
    }
    if (word === 'words' && start === indent) return answer({ markdown: '**words**: what this entry takes after its name. A0, A1, ... are handed to its hooks in `self->args`.' });
    if (ARGUMENT.test(word)) return answer({ markdown: `**${word}**: handed to the hooks as \`self->args[${word.slice(1) || 0}]\`.` }, hit, true);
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

module.exports = { explainAt, shapeAt, headersFor, levelsOf, cAt };
