# Project Structure

The repo is flat — all source files live at the root. There are no `src/`, `dist/`, or `test/` directories.

```
ascii-art-js/
├── index.html            # Entry point. Loads p5.js + one sketch script.
├── p5.js                 # Vendored p5 library (do not edit; ~5 MB).
├── ascii_art.js          # ASCII-character sketch (not currently loaded).
├── nothing_pixel_art.js  # Pixel-art sketch (currently loaded by index.html).
├── styles.css            # Layout + per-sketch styling (#asciiDiv, .pixel, hidden video).
├── jsconfig.json         # Editor type-acquisition config for p5.
├── package.json          # npm metadata; only devDependency is @types/p5.
├── package-lock.json
├── README.md
└── .kiro/steering/       # These steering documents.
```

## Conventions

- **One sketch per file.** Each sketch defines its own global `setup()` and `draw()`, plus its own `video` and `asciiDiv` globals. Because p5 global mode expects a single pair of these, only one sketch file should be referenced by `index.html` at a time.
- **Switching sketches** = editing the `<script src="...">` tag in `index.html`, not deleting files. `ascii_art.js` and `nothing_pixel_art.js` are kept side by side as alternatives.
- **DOM output, not canvas.** Sketches render to a `createDiv()` (no p5 canvas); per-frame HTML is built by string concatenation and applied with `.html()`.
- **Webcam input** via `createCapture(VIDEO)`; the live `<video>` element is hidden through CSS (`video { display: none; }`).
- **Brightness-to-glyph mapping** lives in the `density` string constant in `ascii_art.js`. Adjusting the ASCII ramp means editing that constant (and its `.split().reverse().join()` commented variants are kept for reference).
- Keep new sketch files at the root alongside the existing ones and follow the same global-mode structure.
