# def-lang for VS Code

def-lang in VS Code, for `.def` programs and libraries. It works with the compiler,
[deflang-c](https://github.com/Pedram-A-Keyvani/deflang-c), and still supports programs of the
older [Python interpreter](https://github.com/Pedram-A-Keyvani/deflang).

## Install

Download the latest `.vsix` from
[Releases](https://github.com/Pedram-A-Keyvani/deflang-editor/releases), or build one
([CONTRIBUTING.md](CONTRIBUTING.md)). Install it from a terminal:

```console
code --install-extension def-lang-VERSION.vsix
```

Or use VS Code: open Extensions, choose **… → Install from VSIX…**, select the file,
then reload the window with **Developer: Reload Window** from the Command Palette.

A newer `.vsix` installs over the old one the same way.

## Updates

VS Code updates only extensions from the Marketplace, so def-lang looks for updates
itself, once a day, and at once after it is installed or updated:

- **The interpreter it installed** (in `~/.def-lang/deflang`, or the folder you chose)
  is brought up to GitHub's: a git clone is fast-forwarded, a zip is downloaded again.
  One that has changes of its own is left as it is. An interpreter you set up
  yourself (like a working copy of deflang) is never touched.
- **The extension**: if GitHub has a newer release, it offers to install it
  (**Update**, **Not now**, **Don't ask again**).

Only GitHub sees the requests. Check now with **def-lang: Check for updates** (the
extension) or **def-lang: Install or update the interpreter**; turn the daily check off
with the setting `def-lang.checkForUpdates`.

## Uninstall

```console
code --uninstall-extension def-lang.def-lang
```

or in VS Code: Extensions view → def-lang → **Uninstall**.

## Before you start

Install the compiler with `make -C deflang-c install`, as
[its README](https://github.com/Pedram-A-Keyvani/deflang-c#install) says. An app with a `package.txt` is a program of the compiler: the editor reads the
packages it lists to find the words. To use
another compiler, set `def-lang.deflang` to its full path.

## With the compiler

- **Run this program** (the ▶ button on a `.def` file) runs it with `deflang run`.
- **Hover on a phrase**: the phrase, what it does, how the compiler groups the line, its level
  and where it is defined. Ctrl+click goes there.

  ```
  A + B
  Whole numbers stay exact; a result too big for 64 bits stops with an error.
  a_var is (a_shared + 5)
  level 3 · math.def:51
  ```

- **Hover in a library file** also explains `use` lines, the flags and arguments of a
  definition, `words` and `on … in c` lines, and the names in C bodies, such as `dl_compare`.
- **Underlines** show a pattern: its own words solid, what fills it dotted.
- **Only what the file sees**: the extension asks `deflang words` which words the file's lines
  are read with, and `deflang read` how they are grouped. This needs a saved file in a trusted
  workspace, because asking loads the file and runs the C of its libraries' hooks.
- **Colors**, including the C of `machine`, `cshared` and `on … in c` bodies.

## With the older interpreter

A program with a `libraries.toml` runs the def-lang interpreter, with Python 3.11 or newer. When it starts, it looks
for the interpreter: the `def-lang.folder` setting, your shell's `def-lang` alias, or
an installed deflang. If it doesn't find one, it asks, at every start until it is set
up (**Not now** waits for the next start; **Don't ask again** lasts until the next
version of the extension):

- **Install**: gets the interpreter from GitHub into `~/.def-lang/deflang` (or a folder
  you choose), with git or, without git, as a zip.
- **I have it**: you pick your `deflang` folder.

Then it sets everything up by itself: `def-lang.folder` shows the folder, and the
`def-lang` command is added to your terminal (one line in `~/.bashrc` or `~/.zshrc`,
unless a `def-lang` alias is there already). Open a new terminal to use it.

### Commands

- **Run this program** (the ▶ button on a `.def` file): runs it in a terminal. A file
  of a program runs the program's `main.def`.
- **Open console**: the def-lang console in a terminal.
- **Install or update the interpreter**: installs it, as above; or updates it
  (`git pull`, or a new zip).
- **Check for updates**: looks for a newer def-lang now (see Updates).
- **Install library…**: from a git repository (`URL#folder`), into the project or
  global, or a local library (a folder of the project). It installs the libraries
  that library uses too.

### Editing

- **TOML files** (`libraries.toml`, `settings.toml` and other `.toml` files) have
  syntax highlighting, comment toggling and bracket matching. TOML bodies declared
  in `.def` files use the same syntax highlighting. IntelliSense suggests library
  entries and fields in `libraries.toml`, and setting names and expected value kinds
  in `settings.toml` when the program declares them in its `.def` files. Press
  Ctrl+Space to request key suggestions while editing either file.
- **Colors** for comments, `def` lines and their flags, arguments, text, numbers,
  variables and the phrases of your defs. Bodies in another language (Python, HTML,
  CSS, JavaScript, …), including `hook` bodies, are colored in that language.
- **Hover and Ctrl+click** (or F12) on a phrase go to its definition and show its
  description: the comment lines right above it. That covers `def` lines and the
  language-prefixed ones (`python[written] A0 is A1`), so `is` and `say` work too.
  They also work on variables, on the file after `use`, on entry names (`shared`
  in `shared port is 8000`), on flags (`as written`, `regex`), on a language name
  after `def`, and on the language's own keys: entry kinds, fields (`does`, `hook`,
  `words`, …), hook cycles and phases (`define`, `end`, …), `self` itself, and
  `self["…"]` in a Python body (`self["cycle"]`, `self["entry"]`,
  `self["entry"]["body"]`, …), including `DEFINITION.visibility` and
  `DEFINITION.seen_by` in a hook.
- **Find All References** (Shift+F12, or right-click → Find All References) on a
  phrase, variable, entry name or HTML reference lists every use of it in the
  workspace's `.def` files and linked libraries, including the definition itself.
  The longest phrase that fits decides which def a use belongs to, as it does when
  the program runs: `take the settings again` is not a use of `take the settings`.
- **Underlines** on hover show how a line is read: a def's fixed words solid, the
  parts that fill its arguments dashed.
- **IntelliSense** offers the phrases a file's program can see, with Tab between the
  arguments (`repeat ▮ times : ▯`), and also variables, statements, flags, files after
  `use`, and the languages a `does in` or `hook … in` line may name. In a Python body
  it offers what `self.`, `self["…"]`, `self["entry"]["…"]` and `DEFINITION.` give:
  `visibility` and `seen_by` in a hook, and a language's `does` gets
  `self["entry"]["template"]`, `["values"]`, `["fill"]` and `["body"]`. It works in a
  `def`, `does` or `hook` body. A library topic file also sees its collection's
  `core`, so authoring `deflang-lib/errors/main.def` has the same words as a program
  that uses `core`.
- **Errors** are underlined in red as you type: unknown names, files that can't be
  found, a missing closing quote, a Python syntax error, and more. They come from the
  interpreter, which reads the program without running it.
- **Format Document** (Shift+Alt+F, or on save with `editor.formatOnSave`): tidies the
  layout, never what a line means. Indentation in spaces, one space between words
  (quoted text and comments as they are), no trailing spaces, no runs of empty lines.
  A body in another language goes one level under its def, formatted by VS Code's
  formatter for that language: HTML, CSS, JavaScript and JSON are built in; Python
  needs a formatter extension (Black, autopep8, Ruff). Without one, the body keeps
  its own layout.
- **Libraries** are found the way the interpreter finds them: copies in `libraries/`,
  local folders, and global ones.
- **In HTML bodies**, `def="name"`, `{name}`, `api="…"` and `href="/…"` lead to the
  def, value, api line or view they name.
- **Inside a body in another language**, hover and IntelliSense are that language's,
  as in a `.html`, `.css` or `.js` file: tag and property help, completions, and so
  on. Python's need a Python extension; in a Python body, def-lang's own helpers
  (`self.`, `self["entry"][…]`, `as_text`, …) are offered too, also under a language
  declared in a `.def` file.

## Settings

| Setting | Is |
|---|---|
| `def-lang.deflang` | the compiler that runs programs; empty: `deflang` on your PATH |
| `def-lang.folder` | the folder that holds the interpreter's `deflang` folder, like `~/code`; filled in by the extension when it finds or installs it |
| `def-lang.python` | the Python (3.11 or newer) that runs def-lang: `python3` (left at that, the one your `def-lang` alias names; `python` on Windows) |
| `def-lang.checkForUpdates` | look for a newer def-lang on GitHub once a day (on by default) |
| `def-lang.compiler` | the compiler asked which words a file sees and how its lines are grouped; empty: `deflang-c/deflang` beside the file or above it |
| `def-lang.formatBodies` | Format Document formats bodies in other languages too (on by default) |
| `def-lang.underline.wordColor` | color of the underline under a def's fixed words, `#rrggbb`: in `settings.json`, click its color box to pick one (a theme color id like `charts.blue` works too) |
| `def-lang.underline.argumentColor` | color of the underline under the parts that fill a def's arguments |

The colors work with light and dark themes. Your own
`editor.tokenColorCustomizations` replace them.
