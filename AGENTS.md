# AGENTS.md

## What this is

Treeline: a static web app that turns indented text (or file paths) into tree output.
No package.json, build step, test suite, linter, or CI.

- `index.html` — markup + `<head>` (fonts, pinned mermaid, links below)
- `css/styles.css` — all styles
- `js/` — ES modules, entry point `js/main.js` loaded as `<script type="module">`

## Run / verify

Serve the directory (`python -m http.server`, `npx serve`) and open it in a browser.
**`file://` no longer works** — ES modules are blocked from file origins in Chrome/Firefox.
Verification is manual: type in the editor, check preview/status, exercise Copy/Share and the
Export menu (Download / Export HTML / Export Image) buttons. There is no `npm`/`pytest`/etc. to run.

Needs network for Google Fonts and mermaid (`https://cdn.jsdelivr.net/npm/mermaid@10.9.1/...`,
pinned — don't bump casually). The app degrades if mermaid fails to load; keep that degradation.

## Code style (differs from modern defaults — match it)

- No arrow functions, template literals, or optional chaining. Use `function () {}`, `+` string
  concatenation, and explicit checks.
- `const`/`let` are fine; double quotes for strings; 2-space indent; zero comments.
- Plain ES5-flavored ES2015+: `Object.assign`, `Array.from`, `async/await` are used, but syntax
  stays conservative.

## Module layout (one-way imports, no cycles)

```
dom.js      elements map (getElementById cache)      → none
parser.js   indent/path parsing, build/sort/limit/decorate → none
options.js  control state collect/apply/read         → none
formats.js  renderers + generateTree                 → parser
export.js   clipboard, saves, image export, share codec → dom, options, formats
main.js     render pipeline, editor keys, mermaid, session, wiring, init → all
```

`main.js` is the entry: it wires events, restores session/share state, calls `render()`, then
`enableDownloads()`. Adding a format means `formats.js` `formatOutput()` plus `OUTPUT_EXTENSIONS`.

### Adding an option

Controls are serialized generically by `collectControlState()`/`applyControlState()` (`options.js`):
checkboxes/text/selects are keyed by element `id`, radios by `name`. Drop a control into the
options panel markup and it automatically persists and participates in share links — no state
object to update. `readOptions()` is where value coercion happens (e.g. `maxDepth` → Number).

## Persistence & sharing

- Session autosaves to `localStorage` under `STORAGE_KEY = "treeline:v1"` (`main.js`) on every render.
- Share links encode `{input, options}` as base64url JSON in `#s=...` (`encodeSharePayload()` /
  `readSharedPayload()` in `export.js`); a shared link opens "view mode" (body class `view-mode`)
  until "Edit a copy" is clicked.
- Save path (`saveFile()` in `export.js`): uses `window.claude.use("downloads")` when the host
  provides it, otherwise falls back to a native `<a download>` + Blob. Both Download and Export
  Image buttons are always unhidden — don't re-gate them on the capability.

## Gotchas

- Mermaid diagram rendering is debounced 150 ms and guarded by a render counter to drop stale
  results; mermaid errors leave a stray element that `drawDiagram()` cleans up.
- Branch-marker depth assumes 4-char prefixes (`Math.floor(prefix.length / 4)` in `parser.js`).
- Editor Tab/Enter/indent uses `document.execCommand("insertText")` with a `setRangeText`
  fallback (`replaceRange()` in `main.js`) — keep undo history working.
- Never print/log option or share payloads as if they were code — they're user data.
