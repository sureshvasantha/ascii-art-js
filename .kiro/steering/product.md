# Product

ASCII Art Generator is a browser-based creative coding sketch that converts a live webcam feed into ASCII art or low-resolution pixel art in real time. It runs entirely client-side with no server or build step — open `index.html` in a browser.

There are two interchangeable sketches:

- **ASCII mode** (`ascii_art.js`): maps each webcam pixel's brightness to a character from a ramp (e.g. `  .:░▒▓█`), rendering the result as styled text (`&nbsp;` for spaces, `<br/>` per row).
- **Pixel-art mode** (`nothing_pixel_art.js`, currently wired into `index.html`): quantizes each pixel to white / grey / black in a "Nothing CMF phone" aesthetic and renders colored `<span>` blocks instead of characters.

Only one sketch is loaded at a time; switching modes means editing which `<script>` tag `index.html` references.
