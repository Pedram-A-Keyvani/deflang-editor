# Working on the extension

This folder contains the VS Code extension. Python 3 builds the `.vsix`; Node.js runs
the tests. The compiler and libraries are separate: the extension runs the
compiler selected by `def-lang.deflang`, or the one on your PATH.

| File | Is |
|---|---|
| `extension.js` | connects everything to VS Code: commands, hover, Ctrl+click, Find All References, colours, IntelliSense, errors |
| `lib.js` | reads `.def` files: definitions, phrases, variables, libraries, references (no VS Code in it) |
| `tests/` | Node tests for the reference finder, the grammar, hover help, and the commands (with a stand-in for VS Code) |
| `make_grammar.py` | writes `syntaxes/def.tmLanguage.json`, the colouring grammar |
| `syntaxes/toml.tmLanguage.json` | TOML syntax colouring for `.toml` files and TOML bodies |
| `toml-language-configuration.json` | TOML comments, brackets and quotes |
| `make_palette.py` | checks the colours' contrast (4.5 or more; 3 for flags and comments) and writes them into `package.json` |
| `palette.json` | the colours, for light and dark themes |
| `build_vsix.py` | packs the extension into `def-lang-<version>.vsix`, without Node |

To add a language to the colouring of `.def` bodies, add it to `LANGUAGES` in
`make_grammar.py`. The standalone TOML grammar is maintained in
`syntaxes/toml.tmLanguage.json`.

## Build and install

Run these commands from this folder. Regenerate the grammar or palette only after
editing its source file; then build and install the package:

```console
python3 make_grammar.py
```

```console
python3 make_palette.py
```

```console
python3 build_vsix.py
```

```console
code --install-extension def-lang-VERSION.vsix
```

## Run the tests

```console
node --test tests/*.test.js
```

Then reload VS Code: Ctrl+Shift+P, "Developer: Reload Window".
