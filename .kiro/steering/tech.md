# Tech Stack

## Languages & runtime
- Vanilla JavaScript (ES2020+), no TypeScript or transpiler.
- p5.js creative-coding library, vendored directly as `p5.js` (~5 MB) and loaded via a `<script>` tag (no npm import, no bundler).
- Plain HTML + CSS. No framework.

## Type hints
- `@types/p5` (devDependency) provides IntelliSense in editors.
- `jsconfig.json` enables p5 type acquisition, and each sketch file starts with `/// <reference types="p5" />`.
- p5 is used in **global mode**: `setup()` and `draw()` are declared at the top level and p5 globals (`createCapture`, `createDiv`, `noCanvas`, `loadPixels`, `floor`, `map`, `VIDEO`) are called without a prefix.

## Build & run
- **No build step.** Run by opening `index.html` directly in a modern browser. A webcam must be available and permitted.
- `npm` is used only to install `@types/p5` for editor support; the app itself does not import from `node_modules`.

## Commands
- `npm install` — install dev type definitions (editor support only).
- `npm test` — placeholder; no test framework is configured (the script intentionally errors). Do not assume tests exist.

## Notes
- `package.json` declares `license: ISC`; the README mentions MIT. Treat licensing as unresolved and ask before publishing.
