# End-to-end test

Starts the real app (`app/main.js`) in Electron and drives it like a user:
ribbon clicks, keyboard shortcuts, dialogs, mouse drags, several windows.
Native file dialogs are answered by the test, printing goes to a PDF file.
All test documents (pictures, CSV, `.pbe`) are generated; no user files.

## Run

```sh
cd app && npm install            # once, for Electron
tests/e2e/run.sh                 # all scenarios, ~4 minutes
E2E_ONLY=flyer,merge tests/e2e/run.sh
```

Linux without a display uses `xvfb-run` automatically. Each run gets a fresh
settings folder (`XDG_CONFIG_HOME`), output (PDFs, saved files,
`results.json`) goes to `$E2E_OUT` (default: a new temp folder). Exit code 0
means every check passed; failures are listed at the end.

Real Publisher files (optional, never commit them): build the converter
`app/bin/pub2json` (see `import/`), then

```sh
E2E_PUB_DIR=/path/to/pubs E2E_PUB_MAX=6 LD_LIBRARY_PATH=... tests/e2e/run.sh
```

opens up to `E2E_PUB_MAX` files, edits, undoes/redoes, saves as `.pbe`,
reopens, compares and exports a PDF. Logs show only file numbers.

## Scenarios (`scenarios/`)

| file | covers |
|---|---|
| 01-ribbon | every `[data-cmd]` has a command, all tabs, layout at 1280×720 and 1920×1080 |
| 02-flyer | template, text editing, styles, WordArt shape + shadow, keys in dialogs, Strg+G / Strg+Umschalt+G, table, long undo/redo walk |
| 03-booklet | linked text boxes across pages, picture with text wrap, header/footer with page numbers, two-page view, undo/redo, save + reopen, PDF, Druckerei-PDF, booklet print |
| 04-merge | CSV data source, fields, record navigation, merge PDF, catalog PDF, undo of merge/catalog |
| 05-windows | copy/paste with pictures between windows, Strg+F6, saving after the other window changed |
| 06-recovery | autosave while typing, renderer crash, automatic restart and recovery |
| 07-menus-keys | F2, Strg+K, Umschalt+F7, F1, Alt+F10, Strg+F, Bild ab; every context menu item on every object kind: no errors, one undo step, exact undo |
| 08-memory | 200 mixed edits: undo cap, DOM size, working set |
| 09-pub-files | real .pub files (only with `E2E_PUB_DIR`) |

`E2E_EXTRA=/some/folder` adds scenario files from another folder (local
experiments). Helpers are in `lib.js`; `js(win, code)` runs code in the
editor with `E` = `window.pubEditor`, `S` = its state, `C` = its commands.
