// Ctrl+click and hover in .def files:
// phrases go to (and show) their def, variables to where they get a value, and
// use / template / assets are in names open the file.
'use strict';
const vscode = require('vscode');
const lib = require('./lib');
const help = require('./help');

let cache = null; // file path -> index of every .def file in the workspace
let texts = null; // file path -> text, to learn the languages (`language NAME`) first
let log = null;   // the "def-lang" panel in View > Output
const listings = new Map(); // file -> what the compiler said it sees

// Asks the compiler about a saved file. Asking loads the file, which runs the C of its
// libraries' hooks, so only in a trusted workspace. null: nothing to go by.
function askCompiler(document, args, parse) {
  const file = document.uri.fsPath;
  if (!vscode.workspace.isTrusted || document.languageId !== 'def-lang' || document.isDirty) return Promise.resolve(null);
  const key = args.join(' ') + '\n' + file;
  if (!listings.has(key)) {
    const compiler = lib.compilerFor(file, (vscode.workspace.getConfiguration('def-lang').get('deflang') || '').trim());
    listings.set(key, !compiler ? Promise.resolve(null) : new Promise(done => {
      require('child_process').execFile(compiler, [args[0], file, ...args.slice(1)], { timeout: 20000, maxBuffer: 4e6 }, (error, output, errors) => {
        if (error) log.appendLine(`${args[0]} of ${file}: ${errors || error}`);
        done(error ? null : parse(output));
      });
    }));
  }
  return listings.get(key);
}
// which words the file sees (else: follow `use`), and how each of its lines is read
const seenWords = document => askCompiler(document, ['words', '--tabs'], lib.parseWords);
const readLines = document => askCompiler(document, ['read'], lib.parseReading);
async function readingAt(document, position) {
  return lib.readingAt(await readLines(document), position.line, document.lineAt(position.line).text, position.character);
}

async function visibleTo(document, all) {
  const visible = lib.visibleIndexes(document.uri.fsPath, all);
  const seen = await seenWords(document);
  return seen ? lib.keepSeen(all, visible, seen) : visible;
}

// Hover marks its text with a faint background that is hard to see in dark themes,
// so the hovered use of a def is underlined, spaces included: its fixed words in
// one colour, the parts that fill its arguments in another (settings
// "def-lang.colors.dark.underlineWord" and "def-lang.colors.dark.underlineArgument", and the light ones).
let underline = null;
let dotted = null; // the argument line
let underlined = null; // the editor that has the underline now

function showUnderline(document, solidRanges, dottedRanges = []) {
  clearUnderline();
  const editor = vscode.window.visibleTextEditors.find(e => e.document === document);
  if (!editor) return;
  editor.setDecorations(underline, solidRanges);
  editor.setDecorations(dotted, dottedRanges);
  underlined = editor;
}

function clearUnderline() {
  if (underlined) {
    underlined.setDecorations(underline, []);
    underlined.setDecorations(dotted, []);
  }
  underlined = null;
}

async function indexes(document) {
  const open = document.languageId === 'def-lang' ? document.getText() : '';
  if (!cache) {
    texts = new Map();
    for (const uri of await vscode.workspace.findFiles('**/*.def', '**/node_modules/**', 5000)) {
      try {
        texts.set(uri.fsPath, Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8'));
      } catch (error) { log.appendLine(`could not read ${uri.fsPath}: ${error}`); }
    }
    // the packages an app is built with (package.txt, package.sum): the words its files are read with
    const starts = [...(vscode.workspace.workspaceFolders || []).map(f => pathNode.join(f.uri.fsPath, 'x.def')),
      ...(document.uri.scheme === 'file' ? [document.uri.fsPath] : [])];
    for (const uri of await vscode.workspace.findFiles('**/package.txt', '**/node_modules/**', 500)) starts.push(pathNode.join(pathNode.dirname(uri.fsPath), lib.startOf(pathNode.dirname(uri.fsPath)) || 'x.def'));
    for (const start of starts) {
      for (const folder of lib.compilerLibraryFolders(start)) {
        for (const file of lib.libraryFiles(folder)) {
          if (!texts.has(file)) {
            try { texts.set(file, fsNode.readFileSync(file, 'utf8')); } catch (error) { log.appendLine(`could not read ${file}: ${error}`); }
          }
        }
      }
    }
    const languages = lib.languageNames(texts.values());
    cache = new Map([...texts].map(([file, text]) => [file, lib.indexText(file, text, languages)]));
    log.appendLine(`found ${cache.size} .def files, ${[...cache.values()].reduce((n, i) => n + i.defs.length, 0)} definitions, languages: ${[...languages].join(', ')}`);
  }
  // an open .def file as it is now, saved or not
  const all = new Map(cache);
  if (open) all.set(document.uri.fsPath, lib.indexText(document.uri.fsPath, open, lib.languageNames([...texts.values(), open])));
  return [...all.values()];
}

// What is under the mouse: a phrase with its defs, or a variable with its first value.
// In a .def file that is the whole line; in an HTML template of a package, the
// def-lang inside {{ ... }}.
// Underlines the pattern the cursor is in, when its line is one; else what was looked up.
async function underlineAt(document, position, solid, dotted) {
  const read = await readingAt(document, position);
  const current = cache && cache.get(document.uri.fsPath);
  const shape = document.languageId === 'def-lang' && current && help.shapeAt(current, position.line, position.character);
  const spans = list => list.map(([start, end]) => new vscode.Range(position.line, start, position.line, end));
  const found = shape || (read && read.solid.length ? read : null); // how the compiler reads it
  showUnderline(document, found ? spans(found.solid) : solid, found ? spans(found.dotted) : dotted);
}

// What help.js says about the place under the cursor, with the indexes it read; or null.
async function explain(document, position) {
  if (document.languageId !== 'def-lang') return null;
  const all = await indexes(document);
  const current = all.find(i => i.file === document.uri.fsPath);
  const found = current && help.explainAt(current, position.line, position.character, all, help.headersFor(current.file));
  return found ? { ...found, all } : null;
}

async function lookup(document, position) {
  const line = document.lineAt(position.line).text;
  let text = line;
  let shift = 0;
  if (document.languageId === 'html') {
    if (!lib.packageFolder(document.uri.fsPath)) return null;
    const inside = lib.templateExpressionAt(line, position.character);
    if (!inside) return null;
    text = inside.text;
    shift = inside.start;
  }
  const all = await indexes(document);
  const current = all.find(i => i.file === document.uri.fsPath);
  // comments (descriptions and examples) get no hover, underline or Ctrl+click
  if (current && lib.isComment(current, position.line)) return null;
  if (current && current.htmlLines.has(position.line)) {
    // in a view's HTML: {name}, api="/api/x", loads="/api/x", href="/x", def="name"
    const reference = lib.htmlReferenceAt(line, position.character);
    if (!reference) return null;
    const targets = lib.resolveHtmlReference(reference, document.uri.fsPath, all);
    if (!targets.length && reference.kind !== 'field') return null;
    const where = new vscode.Range(position.line, reference.start, position.line, reference.end);
    return { all, html: reference, targets, range: where, solid: [where], dotted: [] };
  }
  if (current && current.pythonLines.has(position.line)) return null;

  // the language of a def line (def html ...): where that language is declared
  if (/^def\s/.test(line)) {
    const word = lib.wordAt(line, position.character);
    const declared = word && lib.languageNames([...texts.values(), document.getText()]).has(word.text) && lib.findLanguage(word.text, all);
    if (declared) {
      const where = new vscode.Range(position.line, word.start, position.line, word.start + word.text.length);
      return { all, html: { kind: 'language', value: word.text }, targets: [{ ...declared, label: 'the language' }], range: where, solid: [where], dotted: [] };
    }
  }

  const range = (start, end) => new vscode.Range(position.line, shift + start, position.line, shift + end);
  // only the defs this file sees, as the compiler says
  const visible = await visibleTo(document, all);
  // a word a library declares with `modifier`, `language`, `statement` or `flag`: its declaration
  const entryWord = document.languageId === 'def-lang' && lib.entryWordAt(text, position.character - shift, visible);
  if (entryWord) return { all, hits: [{ ...entryWord.entry }], range: range(entryWord.start, entryWord.end), solid: [range(entryWord.start, entryWord.end)], dotted: [] };
  const hits = lib.findDefinitions(text, position.character - shift, visible);
  if (hits.length) {
    const order = lib.defOrder(lib.orderStarts(document.uri.fsPath), all);
    const structure = lib.structureAt(text, position.character - shift, visible, order);
    const spans = list => list.map(([start, end]) => range(start, end));
    return {
      all, hits, range: range(...hits[0].range),
      solid: structure ? spans(structure.keywords) : [range(...hits[0].range)],
      dotted: structure ? spans(structure.parts) : [],
    };
  }

  const column = position.character - shift;
  // a word that is one argument of a phrase (`green` of `MESSAGE in green`): the phrase it fills
  if (hits.length === 0 && document.languageId === 'def-lang') {
    const order = lib.defOrder(lib.orderStarts(document.uri.fsPath), all);
    const argument = lib.argumentAt(text, column, visible, order);
    if (argument && (argument.written || !lib.findVariable(argument.word, document.uri.fsPath, visible))) {
      const spans = list => list.map(([start, end]) => range(start, end));
      const color = argument.written ? lib.colorNamed(argument.word, argument.name, lib.colorEntries(visible)) : null;
      return { all, hits: [argument.hit], argument: { ...argument, color: color && /colou?r|background/i.test(argument.name) ? color : null },
        range: range(argument.start, argument.end), solid: spans(argument.keywords), dotted: spans(argument.parts) };
    }
  }
  const word = lib.wordAt(text, column);
  if (!word) return null;
  const wordRange = range(word.start, word.start + word.text.length);
  // a modifier or statement in use (`shared port is 8000`), or an entry's own name:
  // point at the `modifier shared` / `statement comment` that declares it
  const atStart = !text.slice(0, word.start).trim();
  const declaration = /^(language|flag|modifier|statement)\s+\w+$/.test(text);
  if (document.languageId === 'def-lang' && (atStart || declaration)) {
    const entries = lib.findEntry(word.text, document.uri.fsPath, visible);
    if (entries.length) return { all, hits: entries, range: wordRange, solid: [wordRange], dotted: [] };
  }
  const found = lib.findVariable(word.text, document.uri.fsPath, visible);
  return found ? { all, found, name: word.text, range: wordRange, solid: [wordRange], dotted: [] } : null;
}

function lineRange(all, file, line) {
  return new vscode.Range(line, 0, line, all.find(i => i.file === file).lines[line].length);
}

// The symbol under the cursor, as found by lookup(), and every place it is used.
function referencesOf(found, file) {
  if (found.html && found.html.kind !== 'language') return lib.referencesForHtml(found.html, file, found.all);
  if (found.hits) {
    const hit = found.hits[0];
    return hit.pattern === undefined ? lib.referencesForWord(hit.name, found.all)
      : lib.referencesForPhrase(hit, found.all);
  }
  if (found.found) return lib.referencesForVariable(found.name, file, found.all);
  return [];
}

// Any error in a provider goes to the panel instead of failing silently.
// the colours' defaults (palette.json, from make_palette.py) and the user's settings over them
const palette = require('./palette.json');
const colourOf = (mode, name) => {
  const value = vscode.workspace.getConfiguration('def-lang.colors').get(`${mode}.${name}`);
  return value || palette.colors[mode][name];
};

function logged(name, provide) {
  return async (...args) => {
    try { return await provide(...args); } catch (error) { log.appendLine(`${name} failed: ${error && error.stack || error}`); return undefined; }
  };
}

// A definition in a hover: its description, its examples (input → result), only its
// def line(s) (the body is a Ctrl+click away), and a link to it.
// A definition where it is used: its phrase, what it does, how the line groups, and where it is.
function describeUse(text, index, line, card, grouped) {
  text.appendCodeblock(card.title, 'def-lang');
  describeComment(text, index, line);
  if (grouped) text.appendCodeblock(grouped, 'def-lang');
  text.appendMarkdown(where(index.file, line));
}

function describe(text, index, line) {
  describeComment(text, index, line);
  text.appendCodeblock(lib.headerOf(index, line), 'def-lang');
  text.appendMarkdown(where(index.file, line));
}

function describeComment(text, index, line) {
  const description = lib.splitDescription(lib.descriptionOf(index, line));
  // each comment line is its own line in the hover
  if (description.text) text.appendMarkdown(description.text.split('\n').join('  \n') + '\n\n');
  for (const example of description.examples) {
    text.appendCodeblock(example.result ? `${example.input}\n→ ${example.result}` : example.input, 'def-lang');
  }
}

function where(file, line) {
  const folder = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(file));
  const name = folder ? require('path').relative(folder.uri.fsPath, file) : file;
  const target = vscode.Uri.file(file).with({ fragment: `L${line + 1}` });
  return `[${name}:${line + 1}](${target})`;
}


function activate(context) {
  setTimeout(() => watchFlags(context), 0);
  registerCommands(context);
  registerPackageFiles(context);
  serveBodies(context);
  log = vscode.window.createOutputChannel('def-lang');
  context.subscriptions.push(log);
  let compilerCheckScheduled = false;
  const checkCompiler = document => {
    if (compilerCheckScheduled || document.languageId !== 'def-lang') return;
    compilerCheckScheduled = true;
    setTimeout(() => needCompiler(context), 2000);
    setTimeout(() => startChecks(context), 5000);
  };
  vscode.workspace.textDocuments.forEach(checkCompiler);
  context.subscriptions.push(vscode.workspace.onDidOpenTextDocument(checkCompiler));
  // the colours: settings def-lang.colors.dark.NAME and def-lang.colors.light.NAME, whose
  // defaults are the palette (palette.json, from make_palette.py)
  const line = part => {
    const name = part === 'word' ? 'underlineWord' : 'underlineArgument';
    // a theme colour id like charts.yellow is the CSS variable --vscode-charts-yellow
    const css = colour => colour.startsWith('#') ? colour : `var(--vscode-${colour.replace(/\./g, '-')})`;
    const style = colour => part === 'word'
      ? { borderStyle: 'none none solid none', borderWidth: '0 0 1px 0', borderColor: css(colour) }
      // arguments: 4px dashes with 5px gaps. VS Code has no option for dash spacing, so the
      // dashes are a background drawn through textDecoration (works, but isn't an official API)
      : { textDecoration: `none; background-image: linear-gradient(to right, ${css(colour)} 4px, transparent 4px); `
          + 'background-size: 9px 1px; background-repeat: repeat-x; background-position: left bottom' };
    return vscode.window.createTextEditorDecorationType({
      light: style(colourOf('light', name)), dark: style(colourOf('dark', name)),
    });
  };
  // the syntax colours go into editor.tokenColorCustomizations (user settings). Without any
  // changed colour nothing is written and the extension's defaults apply; the rules of other
  // languages that the user wrote are kept
  const applyColours = async () => {
    const ours = new Set(palette.scopes.map(([scopes]) => JSON.stringify(scopes)));
    const rulesFor = mode => palette.scopes.map(([scopes, name, style]) => ({
      scope: scopes, settings: style ? { foreground: colourOf(mode, name), fontStyle: style } : { foreground: colourOf(mode, name) },
    }));
    const changed = ['dark', 'light'].some(mode => Object.keys(palette.colors[mode])
      .some(name => colourOf(mode, name) !== palette.colors[mode][name]));
    const editor = vscode.workspace.getConfiguration('editor');
    const current = JSON.parse(JSON.stringify(editor.inspect('tokenColorCustomizations').globalValue || {}));
    const others = list => (list || []).filter(rule => !ours.has(JSON.stringify(rule.scope)));
    const semantic = JSON.parse(JSON.stringify(editor.inspect('semanticTokenColorCustomizations').globalValue || {}));
    const light = '[*Light*]';
    for (const [holder, mode] of [[semantic, 'dark'], [semantic[light] = semantic[light] || {}, 'light']]) {
      holder.rules = holder.rules || {};
      for (const [key, name] of [['function:def-lang', 'phrase'], ['variable:def-lang', 'variable']]) {
        if (changed) holder.rules[key] = colourOf(mode, name); else delete holder.rules[key];
      }
    }
    current.textMateRules = others(current.textMateRules);
    current[light] = current[light] || {};
    current[light].textMateRules = others(current[light].textMateRules);
    if (changed) {
      current.textMateRules.push(...rulesFor('dark'));
      current[light].textMateRules.push(...rulesFor('light'));
    }
    // drop what became empty, so the settings file stays clean
    const tidy = value => {
      for (const key of Object.keys(value)) {
        const v = value[key];
        if (Array.isArray(v) ? !v.length : v && typeof v === 'object' ? (tidy(v), !Object.keys(v).length) : false) delete value[key];
      }
      return value;
    };
    const same = (a, b) => JSON.stringify(a || {}) === JSON.stringify(b || {});
    const before = editor.inspect('tokenColorCustomizations').globalValue;
    const beforeSemantic = editor.inspect('semanticTokenColorCustomizations').globalValue;
    const t = tidy(current), m = tidy(semantic);
    if (!same(before, t)) await editor.update('tokenColorCustomizations', Object.keys(t).length ? t : undefined, vscode.ConfigurationTarget.Global);
    if (!same(beforeSemantic, m)) await editor.update('semanticTokenColorCustomizations', Object.keys(m).length ? m : undefined, vscode.ConfigurationTarget.Global);
  };
  const makeLines = () => {
    clearUnderline();
    if (underline) underline.dispose();
    if (dotted) dotted.dispose();
    underline = line('word');
    dotted = line('argument');
  };
  makeLines();
  context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(event => {
    if (event.affectsConfiguration('def-lang.colors')) { makeLines(); applyColours().catch(error => log.appendLine(`colours: ${error.message}`)); }
  }));
  applyColours().catch(error => log.appendLine(`colours: ${error.message}`));
  context.subscriptions.push({ dispose: () => { underline.dispose(); dotted.dispose(); } });
  context.subscriptions.push(
    vscode.window.onDidChangeTextEditorSelection(clearUnderline),
    vscode.window.onDidChangeActiveTextEditor(clearUnderline),
    vscode.window.onDidChangeTextEditorVisibleRanges(clearUnderline),
    vscode.workspace.onDidChangeTextDocument(clearUnderline),
  );
  log.appendLine(`def-lang ${context.extension.packageJSON.version} started: Ctrl+click and hover are on`);
  const selector = { language: 'def-lang' };
  const withTemplates = [selector, { language: 'html' }];
  const watcher = vscode.workspace.createFileSystemWatcher('**/*.def');
  const recolour = new vscode.EventEmitter();
  const forget = () => { cache = null; listings.clear(); recolour.fire(); };
  context.subscriptions.push(recolour);
  watcher.onDidChange(forget);
  watcher.onDidCreate(forget);
  watcher.onDidDelete(forget);
  context.subscriptions.push(watcher);

  context.subscriptions.push(vscode.languages.registerDefinitionProvider(withTemplates, {
    provideDefinition: logged('Ctrl+click', async (document, position) => {
      const said = await explain(document, position);
      if (said && said.target) {
        const there = new vscode.Position(said.target.line, 0);
        return [{ originSelectionRange: new vscode.Range(position.line, said.start, position.line, said.end),
          targetUri: vscode.Uri.file(said.target.file), targetRange: new vscode.Range(there, there), targetSelectionRange: new vscode.Range(there, there) }];
      }
      if (said && said.c) return undefined;
      const found = await lookup(document, position);
      if (!found) return undefined;
      // the whole phrase ("home page") is underlined, not just the word under the mouse
      // a color's name goes to where it is set (`self["colors"]["yellow"] is "33"`); its phrase is
      // a click on the phrase's own words away
      const color = found.argument && found.argument.color;
      const targets = found.html ? found.targets.map(t => [t.file, t.line])
        : color && color.file !== undefined ? [[color.file, color.line]]
        : found.hits ? found.hits.map(h => [h.file, h.line]) : [[found.found.file, found.found.line]];
      return targets.map(([file, line]) => {
        const target = lineRange(found.all, file, line);
        return { originSelectionRange: found.range, targetUri: vscode.Uri.file(file), targetRange: target, targetSelectionRange: target };
      });
    }),
  }));

  context.subscriptions.push(vscode.languages.registerReferenceProvider(withTemplates, {
    provideReferences: logged('Find All References', async (document, position) => {
      const found = await lookup(document, position);
      if (!found) return [];
      return referencesOf(found, document.uri.fsPath).map(ref =>
        new vscode.Location(vscode.Uri.file(ref.file),
          new vscode.Range(ref.line, ref.start, ref.line, ref.end)));
    }),
  }));

  context.subscriptions.push(vscode.languages.registerHoverProvider(withTemplates, {
    provideHover: logged('hover', async (document, position) => {
      clearUnderline();
      const said = await explain(document, position);
      if (said && said.c) return embeddedHover(document, position);
      if (said) {
        const spans = list => list.map(([start, end]) => new vscode.Range(position.line, start, position.line, end));
        showUnderline(document, spans(said.solid), spans(said.dotted));
        return new vscode.Hover(new vscode.MarkdownString(said.markdown), new vscode.Range(position.line, said.start, position.line, said.end));
      }
      // every hover underlines what it is about
      const marked = (markdown, start, end) => {
        const range = new vscode.Range(position.line, start, position.line, end);
        underlineAt(document, position, [range]);
        return new vscode.Hover(new vscode.MarkdownString(markdown), range);
      };
      const all = document.languageId === 'def-lang' ? await indexes(document) : [];
      const current = all.find(i => i.file === document.uri.fsPath);
      const ownLine = !current || (!lib.isComment(current, position.line) &&
        !current.pythonLines.has(position.line) && !current.htmlLines.has(position.line));
      // a word of the compiler (ccode, beside, cshared, given, int, ...): what it means; the lines
      // under a ccode count as another language, but its given lines are the compiler's
      if (document.languageId === 'def-lang' && current && ownLine) {
        const entryWord = lib.entryWordAt(document.lineAt(position.line).text, position.character, lib.visibleIndexes(document.uri.fsPath, all));
        if (entryWord) {
          const owner = all.find(i => i.file === entryWord.entry.file);
          const help = owner ? lib.entryDescription(owner, entryWord.entry.line) : '';
          return marked(`**${entryWord.entry.name}** (${entryWord.entry.kind}): ${help || 'declared in ' + path.basename(entryWord.entry.file)}`, entryWord.start, entryWord.end);
        }
      }
      if (document.languageId === 'def-lang' && (!current || (!lib.isComment(current, position.line) && !current.htmlLines.has(position.line)))) {
        const word = lib.compilerWordAt(document.lineAt(position.line).text, position.character);
        if (word) return marked(`**${word.word}**: ${lib.COMPILER_HELP[word.word]}`, word.start, word.end);
      }
      // a language key (an entry kind, a field, or a cycle/phase in a hook): its own help
      if (document.languageId === 'def-lang' && ownLine) {
        const key = lib.keyAt(document.lineAt(position.line).text, position.character);
        if (key) return marked(lib.KEY_HELP[key.key], key.start, key.end);
      }
      // a flag on a def line (as written, regex): what it means and when to use it
      const flag = document.languageId === 'def-lang' && /^def\s/.test(document.lineAt(position.line).text) &&
        lib.flagAt(document.lineAt(position.line).text, position.character,
          lib.languageNames([...texts.values(), document.getText()]));
      if (flag) return marked(lib.FLAG_HELP[flag.flag], flag.start, flag.end);
      // self, its keys and their fields in a Python body, including a language's does
      if (document.languageId === 'def-lang' && current && current.pythonLines.has(position.line)) {
        const bodyLine = document.lineAt(position.line).text;
        const selfField = lib.selfFieldAt(bodyLine, position.character);
        if (selfField && selfField.documentation) return new vscode.Hover(
          new vscode.MarkdownString(`**${selfField.label}**: ${selfField.documentation}`),
          new vscode.Range(position.line, selfField.start, position.line, selfField.end));
        const selfKey = lib.selfKeyAt(bodyLine, position.character);
        if (selfKey && lib.KERNEL_HELP[selfKey.key]) return new vscode.Hover(
          new vscode.MarkdownString(`**self["${selfKey.key}"]**: ${lib.KERNEL_HELP[selfKey.key]}`),
          new vscode.Range(position.line, selfKey.start, position.line, selfKey.end));
        // a field of a known value (`DEFINITION.visibility`, `ENTRY["body"]`)
        const member = lib.objectFieldAt(bodyLine, position.character);
        if (member && member.documentation) return new vscode.Hover(
          new vscode.MarkdownString(`**${member.label}**: ${member.documentation}`),
          new vscode.Range(position.line, member.start, position.line, member.end));
        const atSelf = lib.pythonSelfAt(bodyLine, position.character);
        if (atSelf) return new vscode.Hover(new vscode.MarkdownString(lib.KEY_HELP.self),
          new vscode.Range(position.line, atSelf.start, position.line, atSelf.end));
      }
      const found = await lookup(document, position);
      if (!found) return document.languageId === 'def-lang' ? embeddedHover(document, position) : undefined;
      const text = new vscode.MarkdownString();
      if (found.html) {
        // a def (a script, a view, a language, a {name} that is a def) is shown with its
        // description; a variable or an api line is shown as that line
        const isDef = target => ['puts in', 'the view', 'is the def', 'the language', 'comes from'].includes(target.label);
        const intro = {
          field: found.targets.length ? `**{${found.html.value}}** in the page:`
            : `**{${found.html.value}}** is not filled in anywhere: nothing replaces it (\`with "{${found.html.value}}" replaced by ...\`), and no \`put ... at "${found.html.value}"\` sends it.`,
          api: `The api at **${found.html.value}**:`,
          def: `This element's content is the result of **${found.html.value}**:`,
        }[found.html.kind];
        if (intro) text.appendMarkdown(intro + '\n\n');
        found.targets.forEach((target, i) => {
          const index = found.all.find(x => x.file === target.file);
          if (found.html.kind === 'field') text.appendMarkdown(`${i ? '\n\n' : ''}It ${target.label}:\n\n`);
          if (isDef(target)) describe(text, index, target.line);
          else {
            text.appendCodeblock(index.lines[target.line].trim(), 'def-lang');
            text.appendMarkdown(where(target.file, target.line));
          }
        });
      } else if (found.hits) {
        if (found.argument) {
          const { word, name, written, color } = found.argument;
          text.supportHtml = true;
          text.appendMarkdown(`**${word}** is what ${name} is given` + (written ? ', as written: the word itself, not a value' : '') + '.');
          if (color) text.appendMarkdown(` It is a color: <span style="color:${color.color};">■■■</span> ${color.color}` +
            (color.code !== undefined ? ` (\`"${color.code}"\` in \`${color.table}\`)` : '') + '.');
          text.appendMarkdown('\n\n');
        }
        const read = await readingAt(document, position);
        const cards = found.hits.map(hit => {
          const index = found.all.find(x => x.file === hit.file);
          // on a definition itself the whole header is what matters
          const here = hit.file === document.uri.fsPath && hit.line === position.line;
          return { hit, index, card: here ? null : help.cardOf(index, hit.def ? hit.def.line : hit.line, hit.pattern) }; // its own phrase of a shared body
        });
        // the one the compiler takes, when it says
        const taken = read ? cards.filter(c => c.card && c.card.title === read.phrase) : [];
        (taken.length ? taken.slice(0, 1) : cards).forEach(({ hit, index, card }, i) => {
          if (i) text.appendMarkdown('\n\n---\n\n');
          if (card) describeUse(text, index, hit.line, card, read && read.grouped);
          else describe(text, index, hit.line);
        });
      } else {
        const index = found.all.find(x => x.file === found.found.file);
        text.appendMarkdown(`**${found.name}** gets its first value here:\n\n`);
        text.appendCodeblock(index.lines[found.found.line].trim(), 'def-lang');
        text.appendMarkdown(where(found.found.file, found.found.line));
      }
      await underlineAt(document, position, found.solid, found.dotted);
      return new vscode.Hover(text, found.range);
    }),
  }));

  // Colors get a box before them. A hex color (`"#0dbc79"`, `#2f5d50` in CSS) gets VS Code's own,
  // which opens the color picker and writes the hex picked. A color's name (a name in a colors or
  // backgrounds table, or a word given as written to COLOR or BACKGROUND) gets one that only shows
  // it: the name is a word of the table, not a value to pick; its hover says where it is set.
  const colorsOf = async document => {
    const all = await indexes(document);
    const current = all.find(i => i.file === document.uri.fsPath);
    if (!current) return [];
    const visible = await visibleTo(document, all);
    return lib.colorsIn(current, visible, lib.defOrder(lib.orderStarts(document.uri.fsPath), all));
  };
  context.subscriptions.push(vscode.languages.registerColorProvider(selector, {
    provideDocumentColors: logged('color boxes', async document => {
      const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
      return (await colorsOf(document)).filter(found => found.hex).map(found =>
        new vscode.ColorInformation(new vscode.Range(found.line, found.start, found.line, found.end), new vscode.Color(...rgb(found.color), found.alpha ?? 1)));
    }),
    provideColorPresentations: logged('color picked', (color) => {
      const byte = c => Math.round(c * 255).toString(16).padStart(2, '0');
      return [new vscode.ColorPresentation('#' + [color.red, color.green, color.blue].map(byte).join('') + (color.alpha < 1 ? byte(color.alpha) : ''))];
    }),
  }));
  const shownBox = vscode.window.createTextEditorDecorationType({
    before: { contentText: '\u00a0', width: '0.8em', height: '0.8em', margin: '0.1em 0.2em 0 0.2em', border: '1px solid', borderColor: new vscode.ThemeColor('editorWidget.border') },
  });
  context.subscriptions.push(shownBox);
  const showNamedColors = logged('named color boxes', async editor => {
    if (!editor || editor.document.languageId !== 'def-lang') return;
    const named = (await colorsOf(editor.document)).filter(found => !found.hex);
    editor.setDecorations(shownBox, named.map(found => {
      const hover = new vscode.MarkdownString(`**${found.name}** is the color ${found.color}` +
        (found.code !== undefined ? `: \`"${found.code}"\` in \`${found.table}\`` : ', by its name') +
        (found.from ? `, set at ${where(found.from.file, found.from.line)}` : '') + '. Change it there; this box only shows it.');
      return { range: new vscode.Range(found.line, found.start, found.line, found.end), hoverMessage: hover,
        renderOptions: { before: { backgroundColor: found.color } } };
    }));
  });
  let boxesLater = null;
  const showAllNamedColors = () => {
    clearTimeout(boxesLater);
    boxesLater = setTimeout(() => vscode.window.visibleTextEditors.forEach(showNamedColors), 300);
  };
  context.subscriptions.push(
    vscode.window.onDidChangeVisibleTextEditors(showAllNamedColors),
    vscode.workspace.onDidChangeTextDocument(showAllNamedColors),
    recolour.event(showAllNamedColors),
  );
  showAllNamedColors();

  // Colour each def phrase as one item ("count the visit"), from the real defs,
  // on top of the grammar's colours.
  // def phrases are "function" (blue), your variables "variable" (yellow), and lines
  // that start with a `comment is` marker "comment" (the grammar only knows //)
  const legend = new vscode.SemanticTokensLegend(['function', 'variable', 'comment'], []);
  context.subscriptions.push(vscode.languages.registerDocumentSemanticTokensProvider(selector, {
    onDidChangeSemanticTokens: recolour.event,
    provideDocumentSemanticTokens: logged('colours', async document => {
      const all = await indexes(document);
      const current = all.find(i => i.file === document.uri.fsPath);
      const tokens = new vscode.SemanticTokensBuilder(legend);
      // only the defs this file sees, and the variables of the files it uses
      const visible = await visibleTo(document, all);
      const names = lib.variableNames(visible);
      for (let n = 0; n < document.lineCount; n++) {
        const line = document.lineAt(n).text;
        // in a view's HTML, {name} is a variable
        if (current.htmlLines.has(n)) {
          for (const m of line.matchAll(/\{(\w+)\}/g)) tokens.push(n, m.index + 1, m[1].length, 1, 0);
          continue;
        }
        if (lib.isComment(current, n)) {
          const start = line.length - line.trimStart().length;
          tokens.push(n, start, line.trimEnd().length - start, 2, 0);
          continue;
        }
        // def lines, `means` lines and `use` lines are coloured by the grammar; Python bodies by Python
        if (current.pythonLines.has(n) || current.definitionLines.has(n) ||
            /^\s*(def\s|use\s|argument\s|comment\s|indent\s)/.test(line) || /^\s+on\s+\w+\s+in\s+c\s*$/.test(line) || /^\S.*\smeans\s/.test(line)) continue;
        const phrases = lib.phrasesIn(line, visible);
        const items = [...phrases.map(p => [...p, 0]), ...lib.variablesIn(line, names, phrases).map(v => [...v, 1])];
        for (const [start, end, type] of items.sort((a, b) => a[0] - b[0])) tokens.push(n, start, end - start, type, 0);
      }
      return tokens.build();
    }),
  }, legend));

  // IntelliSense: def phrases (with tab stops for their arguments), variables,
  // statements, flags after `def`, names after `use`, and in Python bodies what
  // `self` and the helpers give (lib.completionsAt)
  const KINDS = {
    statement: vscode.CompletionItemKind.Keyword, phrase: vscode.CompletionItemKind.Function,
    follow: vscode.CompletionItemKind.Operator, variable: vscode.CompletionItemKind.Variable,
    flag: vscode.CompletionItemKind.Keyword, language: vscode.CompletionItemKind.Module,
    import: vscode.CompletionItemKind.File, python: vscode.CompletionItemKind.Method,
  };
  context.subscriptions.push(vscode.languages.registerCompletionItemProvider(selector, {
    provideCompletionItems: logged('completions', async (document, position, token, completion) => {
      const all = await indexes(document);
      const current = all.find(i => i.file === document.uri.fsPath);
      if (!current) return [];
      const languages = new Set(['python', ...all.flatMap(i => i.languageLines.map(l => l.name))]);
      const language = lib.bodyLanguageAt(current, position.line);
      // in def-lang, the extra trigger characters (for HTML and CSS) open nothing
      if (!language && completion.triggerCharacter && completion.triggerCharacter !== '.') return [];
      const theirs = language ? await embeddedCompletions(document, position, language, completion.triggerCharacter) : [];
      if (language && language !== 'python') return theirs;
      return theirs.concat(lib.completionsAt(current, position.line, position.character, all, languages).map(found => {
        const made = new vscode.CompletionItem(found.label, KINDS[found.kind]);
        made.insertText = new vscode.SnippetString(found.insert);
        made.filterText = found.filter;
        made.sortText = found.sort + found.label;
        made.range = new vscode.Range(position.line, found.start, position.line, position.character);
        if (found.detail) made.detail = found.detail;
        if (found.documentation) made.documentation = new vscode.MarkdownString(found.documentation);
        return made;
      }));
    }),
  }, '.', '<', ':', '"', '/'));

  // Format Document (Shift+Alt+F, or on save with editor.formatOnSave): layout only
  // (lib.formatText), and each body in another language by VS Code's formatter for that
  // language (def-lang.formatBodies). The languages come from every file, like the colours.
  context.subscriptions.push(vscode.languages.registerDocumentFormattingEditProvider(selector, {
    provideDocumentFormattingEdits: logged('format', async document => {
      const all = await indexes(document);
      const languages = new Set(['python', ...all.flatMap(i => i.languageLines.map(l => l.name))]);
      const text = document.getText();
      const formatted = vscode.workspace.getConfiguration('def-lang').get('formatBodies', true)
        ? await lib.formatTextWith(text, languages, formatBody)
        : lib.formatText(text, languages);
      if (formatted === text) return [];
      const whole = new vscode.Range(document.positionAt(0), document.positionAt(text.length));
      return [vscode.TextEdit.replace(whole, formatted)];
    }),
  }));

  context.subscriptions.push(vscode.languages.registerDocumentLinkProvider(selector, {
    provideDocumentLinks(document) {
      const links = [];
      for (let n = 0; n < document.lineCount; n++) {
        for (const [start, end, target] of lib.findLinks(document.lineAt(n).text, document.uri.fsPath)) {
          links.push(new vscode.DocumentLink(new vscode.Range(n, start, n, end), vscode.Uri.file(target)));
        }
      }
      return links;
    },
  }));
}

// Warnings for flags a def probably needs (lib.flagWarnings), shown under the def line.
function watchFlags(context) {
  const diagnostics = vscode.languages.createDiagnosticCollection('def-lang');
  context.subscriptions.push(diagnostics);
  const timers = new Map();
  const check = logged('flag warnings', async document => {
    if (document.languageId !== 'def-lang') return;
    const all = await indexes(document);
    const current = all.find(i => i.file === document.uri.fsPath);
    if (!current) return;
    diagnostics.set(document.uri, lib.flagWarnings(current, all).map(w => {
      const range = new vscode.Range(w.line, 0, w.line, document.lineAt(w.line).text.length);
      const warning = new vscode.Diagnostic(range, w.message, vscode.DiagnosticSeverity.Warning);
      warning.source = 'def-lang';
      return warning;
    }));
  });
  // while typing: once it pauses for half a second
  const later = document => {
    clearTimeout(timers.get(document.uri.toString()));
    timers.set(document.uri.toString(), setTimeout(() => check(document), 500));
  };
  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument(check),
    vscode.workspace.onDidSaveTextDocument(check),
    vscode.workspace.onDidChangeTextDocument(event => later(event.document)),
    vscode.workspace.onDidCloseTextDocument(document => diagnostics.delete(document.uri)),
  );
  vscode.workspace.textDocuments.forEach(check);
}

// ---- running programs and managing an app's packages, with your deflang compiler

const childProcess = require('child_process');
const fsNode = require('fs');
const pathNode = require('path');

const quote = text => '"' + text.replace(/(["\\$`])/g, '\\$1') + '"';

// A terminal for a command of the compiler, in the folder cwd: one per name, and a new run replaces
// the old one, so a program that still waits for input never takes the next command as its input.
function terminal(context, name, cwd) {
  for (const old of vscode.window.terminals) if (old.name === name) old.dispose();
  const made = vscode.window.createTerminal({ name, cwd });
  made.show();
  return made;
}

// A command: what goes wrong is shown, and written to the def-lang output.
function command(name, run) {
  return async (...args) => {
    try { return await run(...args); } catch (error) {
      log.appendLine(`${name} failed: ${error && error.stack || error}`);
      vscode.window.showErrorMessage(`def-lang: ${name} failed: ${error && error.message || error}`);
      return undefined;
    }
  };
}

// The compiler: the def-lang.deflang setting, else the one built beside the file (deflang-c, for
// working on it), else the one on the PATH.
function deflangCommand(file) {
  const found = lib.compilerFor(file || currentFile(), (vscode.workspace.getConfiguration('def-lang').get('deflang') || '').trim());
  return found ? quote(found) : 'deflang';
}
const currentFile = () => {
  const editor = vscode.window.activeTextEditor;
  return editor && editor.document.uri.scheme === 'file' ? editor.document.uri.fsPath : pathNode.join(require('os').homedir(), 'x.def');
};

// Whether the compiler can be run; at the first .def file of a start, once, says how to get it.
async function needCompiler(context) {
  const found = lib.compilerFor(currentFile(), (vscode.workspace.getConfiguration('def-lang').get('deflang') || '').trim());
  if (found) return;
  const version = context.extension.packageJSON.version;
  if (context.globalState.get('def-lang.dontAskSetUp') === version) return;
  const how = 'How to install it', choose = 'I have it: choose the file…', never = "Don't ask again";
  const choice = await vscode.window.showInformationMessage('def-lang: to run programs and read them the way the compiler does, the extension needs the deflang compiler.', how, choose, 'Not now', never);
  if (choice === how) vscode.env.openExternal(vscode.Uri.parse('https://github.com/Pedram-A-Keyvani/deflang-c#install'));
  else if (choice === choose) {
    const picked = await vscode.window.showOpenDialog({ canSelectFiles: true, canSelectFolders: false, openLabel: 'This is deflang' });
    if (picked && picked.length) await vscode.workspace.getConfiguration('def-lang').update('deflang', picked[0].fsPath, vscode.ConfigurationTarget.Global);
  } else if (choice === never) context.globalState.update('def-lang.dontAskSetUp', version);
}

// package.txt and package.sum: hover says what a line means and where its package is; Ctrl+click
// goes to the start file or to the package; completion offers the three line words
function registerPackageFiles(context) {
  const selector = { language: 'def-package' };
  const placeOf = (file, word) => {
    const target = lib.packageTarget(file, word);
    if (!target || !fsNode.existsSync(target)) return null;
    if (!fsNode.statSync(target).isDirectory()) return target;
    for (const candidate of ['package.txt']) if (fsNode.existsSync(pathNode.join(target, candidate))) return pathNode.join(target, candidate);
    return lib.filesIn(target)[0] || null;
  };
  context.subscriptions.push(vscode.languages.registerHoverProvider(selector, {
    provideHover: logged('package hover', (document, position) => {
      const file = document.uri.fsPath;
      const word = lib.packageWordAt(document.lineAt(position.line).text, position.character);
      if (!word) return undefined;
      const range = new vscode.Range(position.line, word.start, position.line, word.end);
      const text = new vscode.MarkdownString();
      if (word.help) text.appendMarkdown(word.help);
      else if (word.kind === 'address') {
        const target = lib.packageTarget(file, word);
        const as = word.line[0] === 'needs' ? word.line[4] : null;
        text.appendMarkdown(`**${word.value}**: ${as ? `called \`${as}\` here (\`use ${as}/FILE\`), ` : ''}${word.line[0] === 'needs' ? `version ${word.line[2]}` : 'replaced by a folder'}\n\n`);
        text.appendMarkdown(target && fsNode.existsSync(target) ? `Kept in \`${target}\`.` : 'Not installed: run `deflang install`.');
      } else if (word.kind === 'name') {
        text.appendMarkdown(`**${word.value}**: what this package calls \`${word.line[1]}\`. \`use ${word.value}/FILE\` brings in a file of it, and \`use ${word.value}\` all the files at its top.`);
      } else if (word.kind === 'version') {
        text.appendMarkdown(`**${word.value}**: a tag of the package's git repository.`);
      } else if (word.kind === 'file') {
        const target = lib.packageTarget(file, word);
        text.appendMarkdown(target && fsNode.existsSync(target) ? `**${word.value}**: where the program starts.` : `**${word.value}**: there is no such file.`);
      } else if (word.kind === 'folder') {
        const target = lib.packageTarget(file, word);
        text.appendMarkdown(target && fsNode.existsSync(target) ? `**${word.value}**: the folder used instead of \`${word.line[1]}\`.` : `**${word.value}**: there is no such folder.`);
      }
      return new vscode.Hover(text, range);
    }),
  }));
  context.subscriptions.push(vscode.languages.registerDefinitionProvider(selector, {
    provideDefinition: logged('package definition', (document, position) => {
      const word = lib.packageWordAt(document.lineAt(position.line).text, position.character);
      const target = word && placeOf(document.uri.fsPath, word);
      return target ? new vscode.Location(vscode.Uri.file(target), new vscode.Position(0, 0)) : undefined;
    }),
  }));
  context.subscriptions.push(vscode.languages.registerCompletionItemProvider(selector, {
    provideCompletionItems: logged('package completion', (document, position) => {
      const before = document.lineAt(position.line).text.slice(0, position.character);
      if (/^\s*\w*$/.test(before)) {
        return ['start', 'needs', 'replace'].map(word => {
          const item = new vscode.CompletionItem(word, vscode.CompletionItemKind.Keyword);
          item.documentation = new vscode.MarkdownString(lib.PACKAGE_HELP[word]);
          return item;
        });
      }
      if (/^\s*needs\s+\S+\s+\S+\s+\w*$/.test(before)) return [new vscode.CompletionItem('as', vscode.CompletionItemKind.Keyword)];
      return undefined;
    }),
  }));
}

function registerCommands(context) {
  const fileOf = uri => (uri && uri.fsPath) || (vscode.window.activeTextEditor && vscode.window.activeTextEditor.document.uri.fsPath);
  context.subscriptions.push(vscode.commands.registerCommand('def-lang.run', command('run', async uri => {
    const file = fileOf(uri);
    if (!file || !file.endsWith('.def')) return vscode.window.showInformationMessage('Open a .def file to run it.');
    const document = vscode.workspace.textDocuments.find(d => d.uri.fsPath === file);
    if (document && document.isDirty) await document.save();
    // a file of an app runs the app (its package.txt's start file); a library's file is not a program
    const folder = lib.appFolder(file);
    const target = lib.startOf(folder) ? folder : file;
    if (!lib.compilerFor(file, (vscode.workspace.getConfiguration('def-lang').get('deflang') || '').trim())) {
      const how = 'How to install it';
      if (await vscode.window.showErrorMessage('def-lang: the deflang compiler was not found, so the program cannot run. Set `def-lang.deflang` to it, or put it on your PATH.', how) === how)
        vscode.env.openExternal(vscode.Uri.parse('https://github.com/Pedram-A-Keyvani/deflang-c#install'));
      return;
    }
    // `deflang run` never fetches: packages the app needs and does not have yet are installed first
    const missing = lib.missingPackages(folder);
    const install = 'Install and run';
    if (missing.length && await vscode.window.showInformationMessage(`def-lang: this app needs ${missing.join(', ')}, which is not installed yet.`, install, 'Not now') !== install) return;
    const shell = terminal(context, 'def-lang: ' + pathNode.basename(target), folder);
    if (missing.length) shell.sendText(`${deflangCommand(file)} install ${quote(folder)}`);
    shell.sendText(`${deflangCommand(file)} run ${quote(target)}`);
  })));
  context.subscriptions.push(vscode.commands.registerCommand('def-lang.checkForUpdates', logged('check for updates', () => checkForUpdates(context, true))));

  // an app's packages: the commands of the compiler, in a terminal where their answers show
  const appOfFile = () => {
    const file = fileOf();
    return file && file.endsWith('.def') ? lib.appFolder(file) : null;
  };
  context.subscriptions.push(vscode.commands.registerCommand('def-lang.newApp', command('new app', async () => {
    const parent = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, openLabel: 'Make the app in here' });
    if (!parent || !parent.length) return;
    const name = await vscode.window.showInputBox({ prompt: 'The name of the app', placeHolder: 'my-app', validateInput: v => /^[A-Za-z0-9][\w.-]*$/.test(v) ? null : 'letters, digits, - _ and .' });
    if (!name) return;
    terminal(context, 'def-lang new', parent[0].fsPath).sendText(`${deflangCommand()} new ${quote(name)}`);
  })));
  context.subscriptions.push(vscode.commands.registerCommand('def-lang.addPackage', command('add package', async () => {
    const app = appOfFile();
    if (!app) return vscode.window.showInformationMessage('Open a .def file of the app first.');
    const what = await vscode.window.showInputBox({ prompt: `Add a package to ${pathNode.basename(app)}: its address, and @VERSION for another than the newest`, placeHolder: 'github.com/someone/shapes@v1.2.0' });
    if (!what) return;
    terminal(context, 'def-lang add', app).sendText(`${deflangCommand()} add ${quote(app)} ${quote(what)}`);
  })));
  // a window with a color picker for every color, in dark and light themes, and a reset button each
  let colourPanel;
  context.subscriptions.push(vscode.commands.registerCommand('def-lang.pickColors', logged('pick colors', async () => {
    if (colourPanel) return colourPanel.reveal();
    colourPanel = vscode.window.createWebviewPanel('defLangColors', 'def-lang colors', vscode.ViewColumn.Beside, { enableScripts: true });
    colourPanel.onDidDispose(() => { colourPanel = undefined; });
    const config = () => vscode.workspace.getConfiguration('def-lang.colors');
    const state = () => Object.keys(palette.colors.dark).map(name => ({
      name, label: palette.labels[name],
      dark: colourOf('dark', name), light: colourOf('light', name),
      darkDefault: palette.colors.dark[name], lightDefault: palette.colors.light[name],
    }));
    const send = () => colourPanel && colourPanel.webview.postMessage({ rows: state() });
    colourPanel.webview.onDidReceiveMessage(async message => {
      const target = vscode.ConfigurationTarget.Global;
      if (message.reset === 'all') {
        for (const mode of ['dark', 'light']) for (const name of Object.keys(palette.colors[mode])) await config().update(`${mode}.${name}`, undefined, target);
      } else if (message.reset) {
        await config().update(message.reset, undefined, target);
      } else if (message.set && /^#[0-9a-fA-F]{6}$/.test(message.value)) {
        await config().update(message.set, message.value.toUpperCase(), target);
      }
      send();
    });
    const nonce = String(Math.random()).slice(2);
    colourPanel.webview.html = `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'">
<style>
body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); padding: 1em 2em; }
table { border-collapse: collapse; } td, th { padding: 4px 14px 4px 0; text-align: left; font-weight: normal; }
th { color: var(--vscode-descriptionForeground); }
input[type=color] { width: 44px; height: 26px; border: 1px solid var(--vscode-widget-border, #888); background: none; padding: 0; }
button { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); border: 0; padding: 3px 10px; cursor: pointer; }
button:disabled { opacity: .35; cursor: default; }
code { font-family: var(--vscode-editor-font-family); }
</style></head><body>
<h2>def-lang colors</h2>
<p><button id="all">Reset all</button></p>
<table id="t"></table>
<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
const table = document.getElementById('t');
const initial = ${JSON.stringify({ rows: state() }).replace(/</g, '\\u003c')};
const cell = (row, mode) => {
  const shown = /^#[0-9a-fA-F]{6}$/.test(row[mode]) ? row[mode] : row[mode + 'Default'];
  const value = row[mode], same = value.toLowerCase() === row[mode + 'Default'].toLowerCase();
  return '<td><input type="color" value="' + shown.toLowerCase() + '" data-set="' + mode + '.' + row.name + '"></td>'
    + '<td><button data-reset="' + mode + '.' + row.name + '"' + (same ? ' disabled' : '') + '>Reset</button></td>';
};
const render = data => {
  table.innerHTML = '<tr><th></th><th>Dark themes</th><th></th><th>Light themes</th><th></th></tr>'
    + data.rows.map(row => '<tr><td>' + row.label + '</td>' + cell(row, 'dark') + cell(row, 'light') + '</tr>').join('');
};
render(initial);
window.addEventListener('message', event => {
  if (event.data.rows) render(event.data);
});
table.addEventListener('change', event => { if (event.target.dataset.set) vscode.postMessage({ set: event.target.dataset.set, value: event.target.value }); });
table.addEventListener('click', event => { if (event.target.dataset.reset) vscode.postMessage({ reset: event.target.dataset.reset }); });
document.getElementById('all').addEventListener('click', () => vscode.postMessage({ reset: 'all' }));
vscode.postMessage({});
</script></body></html>`;
    send();
  })));
  context.subscriptions.push(vscode.commands.registerCommand('def-lang.resetColors', logged('reset colors', async () => {
    const config = vscode.workspace.getConfiguration('def-lang.colors');
    for (const mode of ['dark', 'light']) {
      for (const name of Object.keys(palette.colors[mode])) {
        await config.update(`${mode}.${name}`, undefined, vscode.ConfigurationTarget.Global);
      }
    }
    vscode.window.showInformationMessage('def-lang: the colors are back to the defaults.');
  })));
  context.subscriptions.push(vscode.commands.registerCommand('def-lang.installPackages', command('install packages', async () => {
    const app = appOfFile();
    if (!app) return vscode.window.showInformationMessage('Open a .def file of the app first.');
    terminal(context, 'def-lang install', app).sendText(`${deflangCommand()} install ${quote(app)}`);
  })));
}

function deactivate() {}

module.exports = { activate, deactivate };

// ---- updates: VS Code only updates extensions from the Marketplace, so this one looks
// at its own GitHub releases: at most once a day (or when asked), and only GitHub sees it

const RELEASES = 'https://api.github.com/repos/Pedram-A-Keyvani/deflang-editor/releases/latest';
const DAY = 24 * 60 * 60 * 1000;

// GET a URL, following redirects (a release's file is served from another host): a Buffer.
function download(url, redirects = 5) {
  const https = require('https');
  return new Promise((resolve, reject) => {
    const request = https.get(url, { headers: { 'User-Agent': 'def-lang-vscode', Accept: 'application/vnd.github+json, application/octet-stream' }, timeout: 15000 }, response => {
      if ([301, 302, 303, 307, 308].includes(response.statusCode) && response.headers.location && redirects > 0) {
        response.resume();
        return resolve(download(new URL(response.headers.location, url).toString(), redirects - 1));
      }
      if (response.statusCode !== 200) {
        response.resume();
        return reject(new Error(response.statusCode === 404 ? 'no release yet' : `GitHub answered ${response.statusCode}`));
      }
      const parts = [];
      response.on('data', part => parts.push(part));
      response.on('end', () => resolve(Buffer.concat(parts)));
    });
    request.on('timeout', () => request.destroy(new Error('GitHub did not answer')));
    request.on('error', reject);
  });
}

// Whether version a (like "0.31.0", or "v0.31.0") is newer than b.
function isNewer(a, b) {
  const parts = v => String(v).replace(/^v/, '').split('.').map(n => parseInt(n, 10) || 0);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}

// At start: the extension is checked once a day, and at once after
// the extension was installed or updated (a version that hasn't run here before).
async function startChecks(context) {
  const mine = context.extension.packageJSON.version;
  const newHere = context.globalState.get('def-lang.lastVersion') !== mine;
  context.globalState.update('def-lang.lastVersion', mine);
  if (!vscode.workspace.getConfiguration('def-lang').get('checkForUpdates', true)) return;
  if (!newHere && Date.now() - context.globalState.get('def-lang.lastUpdateCheck', 0) < DAY) return;
  context.globalState.update('def-lang.lastUpdateCheck', Date.now());
  await checkForUpdates(context, false);
}

async function checkForUpdates(context, asked) {
  const settings = vscode.workspace.getConfiguration('def-lang');
  context.globalState.update('def-lang.lastUpdateCheck', Date.now());
  const mine = context.extension.packageJSON.version;
  let release;
  try {
    release = JSON.parse((await download(RELEASES)).toString('utf8'));
  } catch (error) {
    log.appendLine(`no update check: ${error.message}`);
    if (asked) vscode.window.showWarningMessage(`def-lang couldn't look for updates: ${error.message}.`);
    return;
  }
  const latest = String(release.tag_name || '').replace(/^v/, '');
  const asset = (release.assets || []).find(a => a.name.endsWith('.vsix'));
  if (!latest || !asset || !isNewer(latest, mine)) {
    if (asked) vscode.window.showInformationMessage(`def-lang ${mine} is the latest.`);
    return;
  }
  const update = 'Update', never = "Don't ask again";
  const choice = await vscode.window.showInformationMessage(`def-lang ${latest} is out (you have ${mine}).`, update, 'Not now', never);
  if (choice === never) return settings.update('checkForUpdates', false, vscode.ConfigurationTarget.Global);
  if (choice !== update) return;
  try {
    const file = pathNode.join(require('os').tmpdir(), asset.name);
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Updating def-lang to ${latest}` }, async () => {
      fsNode.writeFileSync(file, await download(asset.browser_download_url));
      await vscode.commands.executeCommand('workbench.extensions.installExtension', vscode.Uri.file(file));
    });
    const reload = 'Reload Window';
    if (await vscode.window.showInformationMessage(`def-lang ${latest} is installed: reload the window to use it.`, reload) === reload) {
      vscode.commands.executeCommand('workbench.action.reloadWindow');
    }
  } catch (error) {
    vscode.window.showErrorMessage(`def-lang wasn't updated: ${error.message}`);
  }
}

// ---- formatting a body in another language with VS Code's own formatter for it

// def-lang's language names -> VS Code's language ids (the same as the colouring grammar's)
const LANGUAGE_IDS = { js: 'javascript', shell: 'shellscript', bash: 'shellscript' };
// ... and the file extension that gives a body document its language
const EXTENSIONS = { html: 'html', css: 'css', javascript: 'js', js: 'js', json: 'json', python: 'py', sql: 'sql',
  markdown: 'md', yaml: 'yaml', shell: 'sh', bash: 'sh' };

// Bodies being formatted, served read-only at def-lang-body:/N.EXT: a document there is
// never an editor tab, can't be saved, and VS Code drops it when it's done.
const BODY_SCHEME = 'def-lang-body';
const bodies = new Map();
let bodyCount = 0;

function serveBodies(context) {
  context.subscriptions.push(vscode.workspace.registerTextDocumentContentProvider(BODY_SCHEME, {
    provideTextDocumentContent: uri => bodies.get(uri.path) || '',
  }));
}

// The body's text formatted by the formatter VS Code has for its language, from column 0;
// null when there is none, or it changed nothing.
async function formatBody(language, text, indent) {
  const id = LANGUAGE_IDS[language] || language;
  const path = `/${++bodyCount}.${EXTENSIONS[language] || 'txt'}`;
  bodies.set(path, text);
  try {
    let document = await vscode.workspace.openTextDocument(vscode.Uri.from({ scheme: BODY_SCHEME, path }));
    if (document.languageId !== id) document = await vscode.languages.setTextDocumentLanguage(document, id);
    const edits = await vscode.commands.executeCommand('vscode.executeFormatDocumentProvider', document.uri, { tabSize: indent, insertSpaces: true });
    if (!edits || !edits.length) return null;
    // apply the edits, last first, so the earlier offsets stay right
    let result = text;
    for (const edit of [...edits].sort((a, b) => document.offsetAt(b.range.start) - document.offsetAt(a.range.start))) {
      result = result.slice(0, document.offsetAt(edit.range.start)) + edit.newText + result.slice(document.offsetAt(edit.range.end));
    }
    return result;
  } finally {
    bodies.delete(path);
  }
}

// ---- hover and IntelliSense inside a body in another language: VS Code's own, for that
// language. The body is served as a document at def-lang-body: (never shown, read-only):
// the whole file with everything outside the body as spaces, so every position is the
// same, and that language's providers are asked there.

async function embeddedDocument(document, position, language) {
  const lines = document.getText().split(/\r?\n/);
  const inBody = n => n >= 0 && n < lines.length && (/^\s/.test(lines[n]) || !lines[n].trim());
  let start = position.line, end = position.line;
  while (inBody(start - 1) && !/^\S/.test(lines[start - 1])) start--;
  while (inBody(end + 1)) end++;
  const content = lines.map((line, n) => (n >= start && n <= end ? line : ' '.repeat(line.length))).join('\n');
  const path = `/${++bodyCount}.${EXTENSIONS[language] || 'txt'}`;
  bodies.set(path, content);
  const id = LANGUAGE_IDS[language] || language;
  let embedded = await vscode.workspace.openTextDocument(vscode.Uri.from({ scheme: BODY_SCHEME, path }));
  if (embedded.languageId !== id) embedded = await vscode.languages.setTextDocumentLanguage(embedded, id);
  return { embedded, done: () => bodies.delete(path) };
}

async function embeddedHover(document, position) {
  const all = await indexes(document);
  const current = all.find(i => i.file === document.uri.fsPath);
  const language = current && lib.bodyLanguageAt(current, position.line);
  if (!language) return undefined;
  const { embedded, done } = await embeddedDocument(document, position, language);
  try {
    const hovers = await vscode.commands.executeCommand('vscode.executeHoverProvider', embedded.uri, position);
    if (!hovers || !hovers.length) return undefined;
    return new vscode.Hover(hovers.flatMap(hover => hover.contents), hovers.find(hover => hover.range)?.range);
  } finally {
    done();
  }
}

async function embeddedCompletions(document, position, language, trigger) {
  const { embedded, done } = await embeddedDocument(document, position, language);
  try {
    const list = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', embedded.uri, position, trigger);
    return list ? list.items : [];
  } finally {
    done();
  }
}
