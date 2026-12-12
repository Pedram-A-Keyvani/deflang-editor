# def-lang for VS Code

def-lang in VS Code, for `.def` programs and libraries. It works with the compiler,
[deflang-c](https://github.com/Pedram-A-Keyvani/deflang-c).

## Install

Download the latest `.vsix` from
[Releases](https://github.com/Pedram-A-Keyvani/deflang-editor/releases), or build one
([below](#build-a-vsix)). Install it from a terminal:

```console
code --install-extension def-lang-VERSION.vsix
```

Or use VS Code: open Extensions, choose **… → Install from VSIX…**, select the file,
then reload the window with **Developer: Reload Window** from the Command Palette.

A newer `.vsix` installs over the old one the same way.

### Build a .vsix

You need git and Python 3, nothing else: no Node.js, npm or `vsce`.

```console
git clone https://github.com/Pedram-A-Keyvani/deflang-editor
```

```console
cd deflang-editor
```

```console
python3 build_vsix.py
```

It writes `def-lang-VERSION.vsix` in the same folder, with the version from `package.json`
(`def-lang-0.74.0.vsix`), and says which file it wrote. Install it as above. To build a newer
one later, run `git pull` first, then `python3 build_vsix.py` again.

To change the extension itself, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Updates

VS Code updates only extensions from the Marketplace, so def-lang looks for a newer release of
itself on GitHub, once a day and at once after it is installed or updated. It offers to install
it (**Update**, **Not now**, **Don't ask again**). Only GitHub sees the request. Check now with
**def-lang: Check for updates**; turn the daily check off with `def-lang.checkForUpdates`.

## Uninstall

```console
code --uninstall-extension def-lang.def-lang
```

or in VS Code: Extensions view → def-lang → **Uninstall**.

## Before you start

The extension needs the compiler. Install it with `make -C deflang-c install`, as
[its README](https://github.com/Pedram-A-Keyvani/deflang-c#install) says. If it can't find
`deflang`, it says so once at the start (**How to install it**, **I have it: choose the file…**,
**Not now**, **Don't ask again**, which lasts until the next version). It never downloads
anything. To use another compiler, set `def-lang.deflang` to its full path.

## With the compiler

### Commands

- **Run this program** (the ▶ button on a `.def` file): runs the app (the file its `package.txt` says it `start`s in) with
  `deflang run` in a terminal. If the app needs packages that are not installed yet, it offers
  **Install and run**: `deflang install`, then `deflang run`.
- **New app…**: `deflang new`, in a folder you choose.
- **Add package…**: `deflang add`, for the app of the open file. Write the address, and
  `@VERSION` for another than the newest.
- **Install packages**: `deflang install`, for the packages the app lists.
- **Check for updates**: looks for a newer def-lang extension.

### Reading

- **Hover on a phrase**: the phrase, what it does, how the compiler groups the line, and where it
  is defined. Ctrl+click goes there.

  ```
  A + B
  Whole numbers stay exact; a result too big for 64 bits stops with an error.
  a_var is (a_shared + 5)
  math.def:55
  ```

- **Hover on a word a phrase is given** (`green` in `MESSAGE in green`): which argument it fills,
  whether it is given as written, and the phrase's own card. Ctrl+click goes to the phrase, or for a
  color's name to where it is set (`self["colors"]["yellow"] is "33"`).

- **Colors** get a box before them, of two kinds:
  - **one you can edit**, before a hex color (`"#0dbc79"`, `#fff`, `#rrggbbaa`, in def-lang text or a
    view's HTML and CSS): click it to pick another color, and its hex is written.
  - **one that only shows**, before a color's name: a name in a `colors` or `backgrounds` table
    (`self["colors"]["green"] is "32"`), or a word given as written to an argument called COLOR or
    BACKGROUND (`MESSAGE in green`, `" ?? " in white on blue`). A name is a word of the table, not a
    value to pick; its hover says where it is set. A terminal code in the table (30-37, 40-47, 90-97,
    100-107) shows as the terminal shows it; a name no table has shows its usual color.

- **Hover in a library file** also explains `use` lines, the flags and arguments of a
  definition, `words` and `hook` lines, the facts a def-lang hook sets (`WORD["naming"] is true`),
  `answers` lines (`answers int or float`, `answers +`, read through `[for SIGN in ...]`), and the
  names in C bodies, such as `dl_compare` or the macro `dl_overflows`.
- **Underlines** show a pattern: its own words solid, what fills it dotted.
- **Only what the file sees**: the extension asks `deflang words` which words the file's lines
  are read with, and `deflang read` how they are grouped. This needs a saved file in a trusted
  workspace, because asking loads the file and runs its libraries' hooks.
- **Packages**: the extension reads the app's `package.txt` and `package.sum` itself, so `use`
  lines, hover and Ctrl+click reach the libraries of the packages the app lists
  (`use lib/math`), and a package's own files see what its own `package.txt` lists.
- **package.txt and package.sum**: coloured, with hover on every word (what `start`, `needs`, `as` and
  `replace` mean, and where a package is kept or whether it is installed), Ctrl+click on the start file or a
  package to open it, and completion of the line words.
- **Blocks of html, css and javascript**: `{name}` in a block of `html` shows what fills it in. A
  part the page has the server put in (`{style}`) leads to the line that replaces it
  (`... with "{style}" replaced by site style`) and to what that names. A field the browser fills
  from the answer (`{visits}`) leads to the `put ... in data at "visits"` that sends it. When
  nothing does either, the hover says so.
- **Colors**, including the C of `machine`, `cshared` and `on … in c` bodies, and bodies in
  another language (HTML, CSS, JavaScript, …).
- **Hover and Ctrl+click** (or F12) on a phrase go to its definition and show its
  description: the comment lines right above it. They also work on variables, on the file after
  `use`, on entry names (`shared` in `shared port is 8000`), on flags, on a language name, and on
  the language's own keys: entry kinds, fields (`words`, `on … in c`), and `self`.
- **Find All References** (Shift+F12) on a phrase, variable or entry name lists every use of it
  in the workspace's `.def` files and the packages it lists, including the definition itself.
  The longest phrase that fits decides which def a use belongs to, as the compiler does.
- **IntelliSense** offers the phrases a file can see, with Tab between the arguments
  (`repeat ▮ times : ▯`), and also variables, statements, flags and files after `use`.
- **Format Document** (Shift+Alt+F, or on save with `editor.formatOnSave`): tidies the
  layout, never what a line means. Indentation in spaces, one space between words
  (quoted text and comments as they are), no trailing spaces, no runs of empty lines.
  A body in another language goes one level under its def, formatted by VS Code's
  formatter for that language (HTML, CSS, JavaScript and JSON are built in).
- **Inside a body in another language**, hover and IntelliSense are that language's,
  as in a `.html`, `.css` or `.js` file.

## Settings

| Setting | Is |
|---|---|
| `def-lang.deflang` | the compiler: its full path; empty: `deflang-c/deflang` beside the file (for working on the compiler), else `deflang` on your PATH |
| `def-lang.checkForUpdates` | look for a newer def-lang on GitHub once a day (on by default) |
| `def-lang.formatBodies` | Format Document formats bodies in other languages too (on by default) |
| `def-lang: Pick colors…` | opens a panel with a color picker for every color, dark and light, and a Reset button each |
| `def-lang.colors.dark.NAME`, `def-lang.colors.light.NAME` | the colors, one setting per item for dark and light themes (`keyword`, `word`, `flag`, `operator`, `phrase`, `variable`, `string`, `number`, `comment`, `regex`, `error`, `underlineWord`, `underlineArgument`), `#rrggbb`; the underlines also take a theme color id like `charts.blue`. Clear one to get the default back |

The colors work with light and dark themes. Your own
`editor.tokenColorCustomizations` replace them.
