/// <reference types="p5" />

/*
  ASCII Camera
  ------------
  Live webcam -> ASCII art, rendered to the DOM. Pick a framing (ratio /
  circle) and a brightness ramp ("font"), then tap the shutter to save the
  current frame as a PNG.

  The ramps below mirror the commented `density` variants from the original
  ascii_art.js (reversed ramps are produced with rev() to stay faithful to
  the .split("").reverse().join("") versions). Add or edit entries in
  DENSITIES or FRAMINGS and the corresponding buttons update automatically.
*/

// reverse a string char-by-char (mirrors the original .split("").reverse().join(""))
const rev = (s) => s.split("").reverse().join("");

function nothingCmfTone(r, g, b) {
  const luminance = r * 0.3 + g * 0.59 + b * 0.11;
  if (luminance > 180) return 255;
  if (luminance > 80) return 120;
  return 0;
}

// Brightness ramps. Index 0 -> darkest pixel, last char -> brightest.
const DENSITIES = [
  { name: "Classic", value: "Ñ@#W$9876543210?!abc;:+=-,._ " },
  { name: "Classic Wide", value: "Ñ@#W$9876543210?!abc;:+=-,._          " },
  { name: "Classic Reversed", value: rev("Ñ@#W$9876543210?!abc;:+=-,._          ") },
  { name: "Classic Rev. Short", value: rev("Ñ@#W$9876543210?!abc;:+=-,._  ") },
  { name: "Shades", value: "       .:-i|=+%O#@" },
  { name: "Shades Tight", value: " .:-i|=+%O#@" },
  { name: "Blocks", value: "       .:░▒▓█" },
  { name: "Blocks Reversed", value: rev(".:░▒▓█") },
  { name: "Blocks Wide", value: "  .:░▒▓█" },
  { name: "Nothing CMF", value: " ░█", toneMap: nothingCmfTone },
];
const DEFAULT_NAME = "Blocks Wide";

const ASCII_COLOR = "#ededed";
const FONT_STACK = "ui-monospace, 'SF Mono', Menlo, Consolas, monospace";

// Framing options. ratio = display width / height; shape is "rect" or "circle".
// Circle uses a square (1:1) grid clipped to a disc.
const FRAMINGS = [
  { name: "4:3", ratio: 4 / 3, shape: "rect" },
  { name: "16:9", ratio: 16 / 9, shape: "rect" },
  { name: "1:1", ratio: 1, shape: "rect" },
  { name: "3:4", ratio: 3 / 4, shape: "rect" },
  { name: "9:16", ratio: 9 / 16, shape: "rect" },
  { name: "Circle", ratio: 1, shape: "circle" },
];
const DEFAULT_FRAMING = "4:3";
const TARGET_CELLS = 8000; // keeps grid density ~constant across framings

let video;
let asciiDiv;
let viewEl;
let hintEl;
let currentDensity = DENSITIES[0].value;
let currentToneMap = DENSITIES[0].toneMap || null;
let currentName = DENSITIES[0].name;
let currentFraming = FRAMINGS[0];
let currentCols = 100;
let currentRows = 80;
let captureW = 0, captureH = 0; // native-aspect capture resolution (set on metadata)
let nativeAspect = 0;
let captureTries = 0;
let lastGrid = [];     // last rendered rows of chars; reused for capture parity
let measureCtx;        // offscreen 2D context used to measure the monospace font
let started = false;
let cameraStream = null;
let cameraRequestId = 0;
let cameraDevices = [];
let currentCameraId = "";
let currentFacingMode = "user";
let cameraConstraints = {};
let captureSizeTimer = null;
let cameraFrameCanvas;
let cameraFrameCtx;
const isMobileCamera = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
  (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);

// native camera zoom (MediaStreamTrack zoom constraint) — no JS scaling
let zoomTrack = null;
let zoomCapable = false;
let zoomDetected = false;
let zoomTries = 0;
let minZoom = 0, maxZoom = 0, stepZoom = 0, currentZoom = 0;

function setup() {
  noCanvas();

  viewEl = document.getElementById("view");
  hintEl = document.getElementById("hint");

  asciiDiv = createDiv();
  asciiDiv.parent(viewEl);
  asciiDiv.id("asciiDiv");

  // used both for fitting the on-screen grid and for sizing the capture canvas
  measureCtx = document.createElement("canvas").getContext("2d");
  cameraFrameCanvas = document.createElement("canvas");
  cameraFrameCtx = cameraFrameCanvas.getContext("2d");

  buildFilters();
  buildFraming();
  wireCameraControls();
  wireCapture();
  wireZoom();
  setupPinch();
  setFraming(DEFAULT_FRAMING); // sets grid size + view shape, then fits
  setDensity(DEFAULT_NAME);    // highlights the default font + updates the label

  startCamera(isMobileCamera ? { facingMode: currentFacingMode } : {});

  // detect native camera zoom (track.applyConstraints zoom) — no math simulation
  setTimeout(initZoom, 400);

  window.addEventListener("resize", fitGrid);
  window.addEventListener("load", fitGrid);

  // friendlier hint if the camera never starts (e.g. permission denied)
  setTimeout(() => {
    if (!started && hintEl) {
      const s = hintEl.querySelector("strong");
      const t = hintEl.querySelector("small");
      if (s) s.textContent = "Waiting for camera access";
      if (t) t.textContent = "Allow access in your browser, then try again";
    }
  }, 6000);
}

function wireCameraControls() {
  const requestBtn = document.getElementById("requestCameraBtn");
  const switchBtn = document.getElementById("switchCameraBtn");
  const select = document.getElementById("cameraSelect");
  if (requestBtn) requestBtn.addEventListener("click", () => startCamera(cameraConstraints));
  if (switchBtn) switchBtn.addEventListener("click", switchCamera);
  if (select) {
    select.addEventListener("change", () => {
      currentCameraId = select.value;
      startCamera({ deviceId: currentCameraId });
      select.hidden = true;
    });
  }
}

async function startCamera(options) {
  cameraConstraints = options;
  const requestId = ++cameraRequestId;
  stopCurrentCamera();
  started = false;
  captureW = 0;
  captureH = 0;
  captureTries = 0;
  if (captureSizeTimer) clearTimeout(captureSizeTimer);
  if (hintEl) {
    hintEl.style.display = "flex";
    const s = hintEl.querySelector("strong");
    const t = hintEl.querySelector("small");
    if (s) s.textContent = "Waiting for camera";
    if (t) t.textContent = "Allow camera access to start";
  }
  const controls = document.getElementById("cameraControls");
  if (controls) controls.hidden = true;
  const select = document.getElementById("cameraSelect");
  if (select) select.hidden = true;
  const requestBtn = document.getElementById("requestCameraBtn");
  if (requestBtn) {
    requestBtn.disabled = true;
    requestBtn.textContent = "Requesting camera access…";
  }
  zoomTrack = null;
  zoomCapable = false;
  zoomDetected = false;
  zoomTries = 0;
  setZoomDisabled(true);

  const constraints = isMobileCamera
    ? { video: { facingMode: { ideal: options.facingMode || currentFacingMode } }, audio: false }
    : { video: true, audio: false };
  if (options.deviceId) constraints.video = { deviceId: { exact: options.deviceId } };

  const element = document.createElement("video");
  element.setAttribute("playsinline", "");
  element.autoplay = true;
  element.muted = true;
  document.body.appendChild(element);
  video = { elt: element, width: 0, height: 0 };

  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error("Camera access is not supported by this browser");
    }
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    if (requestId !== cameraRequestId) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    cameraStream = stream;
    element.srcObject = stream;
    await element.play();
    if (!element.videoWidth || !element.videoHeight) {
      await new Promise((resolve) => element.addEventListener("loadedmetadata", resolve, { once: true }));
    }
    if (requestId !== cameraRequestId) return;
    const track = stream && stream.getVideoTracks()[0];
    const settings = track && track.getSettings ? track.getSettings() : {};
    currentCameraId = settings.deviceId || options.deviceId || "";
    setCaptureSize();
    updateCameraDevices();
    const cameraControls = document.getElementById("cameraControls");
    const switchBtn = document.getElementById("switchCameraBtn");
    if (cameraControls) cameraControls.hidden = false;
    if (switchBtn) {
      // switchBtn.hidden = !isMobileCamera && cameraDevices.length < 2;
      switchBtn.hidden = false;
      const label = isMobileCamera
        ? (currentFacingMode === "environment" ? "Use front camera" : "Use back camera")
        : "Switch camera";
      switchBtn.setAttribute("aria-label", label);
      switchBtn.title = label;
      const accessibleLabel = switchBtn.querySelector(".sr-only");
      if (accessibleLabel) accessibleLabel.textContent = label;
    }
  } catch (error) {
    if (requestId !== cameraRequestId) return;
    console.error("Could not start camera", error);
    const s = hintEl && hintEl.querySelector("strong");
    const t = hintEl && hintEl.querySelector("small");
    if (s) s.textContent = error.name === "NotAllowedError" ? "Camera access needed" : "Camera not available";
    if (t) t.textContent = "Check browser permissions, then try again";
  } finally {
    if (requestId === cameraRequestId) {
      if (requestBtn) {
        requestBtn.disabled = false;
        requestBtn.textContent = "Try camera access again";
      }
    }
  }
}

function stopCurrentCamera() {
  const stream = cameraStream || (video && video.elt && video.elt.srcObject);
  if (stream && typeof stream.getTracks === "function") {
    stream.getTracks().forEach((track) => track.stop());
  }
  cameraStream = null;
  if (video && typeof video.remove === "function") video.remove();
  video = null;
}

function switchCamera() {
  if (isMobileCamera) {
    currentFacingMode = currentFacingMode === "environment" ? "user" : "environment";
    startCamera({ facingMode: currentFacingMode });
    return;
  }
  if (cameraDevices.length < 2) {
    toast("No other cameras found");
    return;
  }
  const select = document.getElementById("cameraSelect");
  if (select) {
    select.hidden = !select.hidden;
    if (!select.hidden) select.focus();
  }
}

async function updateCameraDevices() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
  try {
    cameraDevices = (await navigator.mediaDevices.enumerateDevices())
      .filter((device) => device.kind === "videoinput");
    const select = document.getElementById("cameraSelect");
    if (select) {
      select.innerHTML = "";
      cameraDevices.forEach((device, index) => {
        const option = document.createElement("option");
        option.value = device.deviceId;
        option.textContent = device.label || `Camera ${index + 1}`;
        option.selected = device.deviceId === currentCameraId;
        select.appendChild(option);
      });
    }
    const switchBtn = document.getElementById("switchCameraBtn");
    if (switchBtn) switchBtn.hidden = !isMobileCamera && cameraDevices.length < 2;
  } catch (error) {
    console.error("Could not list cameras", error);
    toast("Could not list cameras");
  }
}

function draw() {
  if (!video || video.width <= 0) return;
  cameraFrameCtx.setTransform(1, 0, 0, 1, 0, 0);
  if (shouldRotateRearCamera()) {
    cameraFrameCtx.translate(video.width, video.height);
    cameraFrameCtx.rotate(Math.PI);
  }
  cameraFrameCtx.drawImage(video.elt, 0, 0, video.width, video.height);
  const px = cameraFrameCtx.getImageData(0, 0, video.width, video.height).data;

  // capture frame is at the camera's native aspect (never squished); we
  // center-crop a region of aspect R from it and sample the ASCII grid from
  // that crop, so faces never stretch when the ratio != the webcam's ratio.
  const srcW = video.width, srcH = video.height; // capture dims (native aspect)
  const cols = currentCols, rows = currentRows;   // ASCII grid for this framing
  const R = currentFraming.ratio;

  let cropW, cropH;
  if (R >= srcW / srcH) { cropW = srcW; cropH = srcW / R; }   // target wider -> crop top/bottom
  else { cropH = srcH; cropW = srcH * R; }                    // target taller -> crop sides
  const cropX = (srcW - cropW) / 2;
  const cropY = (srcH - cropH) / 2;

  const d = currentDensity;
  const len = d.length;
  const mirrorHorizontally = shouldMirrorCamera();
  const grid = new Array(rows);
  let out = "";
  for (let j = 0; j < rows; j++) {
    let row = "";
    const sy = cropY + (j + 0.5) * cropH / rows;
    const py = Math.min(srcH - 1, Math.max(0, Math.floor(sy)));
    const rowBase = py * srcW;
    for (let i = 0; i < cols; i++) {
      const sampleCol = mirrorHorizontally ? cols - 1 - i : i;
      const sx = cropX + (sampleCol + 0.5) * cropW / cols;
      const pxx = Math.min(srcW - 1, Math.max(0, Math.floor(sx)));
      const p = (rowBase + pxx) * 4;
      const avg = currentToneMap
        ? currentToneMap(px[p], px[p + 1], px[p + 2])
        : (px[p] + px[p + 1] + px[p + 2]) / 3;
      let ci = floor(map(avg, 0, 255, 0, len));
      if (ci >= len) ci = len - 1; // brightest pixel still gets the last glyph
      row += d.charAt(ci);
    }
    grid[j] = row;
    out += row + "\n";
  }
  lastGrid = grid;
  // textContent + white-space:pre renders spaces/newlines literally
  asciiDiv.elt.textContent = out;

  if (!started) {
    started = true;
    if (hintEl) hintEl.style.display = "none";
    ensureZoom(); // stream is live -> detect native camera zoom
  }
}

function shouldMirrorCamera() {
  return !isMobileCamera || currentFacingMode === "user";
}

function shouldRotateRearCamera() {
  if (!isMobileCamera || currentFacingMode !== "environment") return false;
  if (screen.orientation && screen.orientation.type) {
    // Some mobile browsers leave the rear-camera frame upside down on this side.
    return screen.orientation.type === "landscape-secondary";
  }
  return typeof window.orientation === "number" &&
    (window.orientation === -90 || window.orientation === 270);
}

/* ---------- filter buttons (one per density "font") ---------- */
function buildFilters() {
  const wrap = document.getElementById("filters");
  if (!wrap) return;
  wrap.innerHTML = "";
  for (const d of DENSITIES) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "filter-btn";
    btn.dataset.filter = d.name;
    btn.textContent = d.name;
    btn.addEventListener("click", () => setDensity(d.name));
    wrap.appendChild(btn);
  }
}

function setDensity(name) {
  const entry = DENSITIES.find((d) => d.name === name) || DENSITIES[0];
  currentDensity = entry.value;
  currentToneMap = entry.toneMap || null;
  currentName = entry.name;
  document.querySelectorAll(".filter-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.filter === entry.name);
  });
  updateState();
}

/* ---------- framing buttons (ratio / circle) ---------- */
function buildFraming() {
  const wrap = document.getElementById("framing");
  if (!wrap) return;
  wrap.innerHTML = "";
  for (const f of FRAMINGS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "framing-btn";
    btn.dataset.framing = f.name;
    btn.textContent = f.name;
    btn.addEventListener("click", () => setFraming(f.name));
    wrap.appendChild(btn);
  }
}

function setFraming(name) {
  const f = FRAMINGS.find((x) => x.name === name) || FRAMINGS[0];
  currentFraming = f;
  const g = computeGrid(f.ratio);
  currentCols = g.cols;
  currentRows = g.rows;
  // capture stays at the camera's native aspect; draw() center-crops to this ratio
  if (viewEl) viewEl.classList.toggle("circle", f.shape === "circle");
  document.querySelectorAll(".framing-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.framing === f.name);
  });
  fitGrid();
  updateState();
}

/* ---------- shared helpers: measure font, size grid, state label ---------- */
function charAspect() {
  measureCtx.font = `100px ${FONT_STACK}`;
  return measureCtx.measureText("M").width / 100; // monospace advance per px of size
}

// cols/rows so the displayed frame has the given ratio at a ~constant cell
// count (a char cell is taller than wide, hence cols/rows = ratio / a)
function computeGrid(ratio) {
  const a = charAspect();
  const k = ratio / a; // cols / rows
  let rows = Math.round(Math.sqrt(TARGET_CELLS / k));
  let cols = Math.round(k * rows);
  if (rows < 10) rows = 10;
  if (cols < 10) cols = 10;
  return { cols, rows };
}

// Size the webcam readback to the camera's native aspect (a light downscale)
// so frames are never squished; draw() center-crops to the chosen ratio instead.
function setCaptureSize() {
  if (captureW > 0 || captureTries++ > 40) return;
  const vw = video && video.elt ? video.elt.videoWidth : 0;
  const vh = video && video.elt ? video.elt.videoHeight : 0;
  if (vw <= 0 || vh <= 0) {
    captureSizeTimer = setTimeout(setCaptureSize, 150);
    return;
  }
  nativeAspect = vw / vh;
  const target = 30000; // ~capture pixel budget (light, well above the ~8000-cell grid)
  captureH = Math.max(48, Math.round(Math.sqrt(target / nativeAspect)));
  captureW = Math.max(48, Math.round(captureH * nativeAspect));
  video.width = captureW;
  video.height = captureH;
  cameraFrameCanvas.width = captureW;
  cameraFrameCanvas.height = captureH;
}

function updateState() {
  const el = document.getElementById("stateLabel");
  if (el) el.textContent = currentFraming.name + " \u00b7 " + currentName;
}

/* ---------- native camera zoom (MediaStreamTrack zoom, not JS scaling) ---------- */
function getVideoTrack() {
  const el = video && video.elt;
  if (!el) return null;
  let stream = el.srcObject;
  if (!stream && typeof el.captureStream === "function") {
    try { stream = el.captureStream(); } catch (e) { stream = null; }
  }
  if (!stream && typeof el.mozCaptureStream === "function") {
    try { stream = el.mozCaptureStream(); } catch (e) { stream = null; }
  }
  if (!stream || typeof stream.getVideoTracks !== "function") return null;
  const tracks = stream.getVideoTracks();
  return tracks && tracks.length ? tracks[0] : null;
}

function initZoom() {
  if (zoomDetected) return true;
  const track = getVideoTrack();
  if (!track) return false;
  zoomDetected = true;
  zoomTrack = track;
  let cap = null;
  try { cap = track.getCapabilities && track.getCapabilities(); } catch (e) { }
  if (cap && cap.zoom && cap.zoom.max > cap.zoom.min) {
    minZoom = cap.zoom.min;
    maxZoom = cap.zoom.max;
    stepZoom = cap.zoom.step || 0;
    let s = null;
    try { s = track.getSettings && track.getSettings(); } catch (e) { }
    currentZoom = (s && typeof s.zoom === "number") ? s.zoom : minZoom;
    zoomCapable = true;
    setZoomDisabled(false);
    updateZoomLabel();
  } else {
    markZoomUnsupported();
  }
  return true;
}

// retry briefly until the stream/track is available (triggered on first frame)
function ensureZoom() {
  if (zoomDetected || zoomTries++ > 20) return;
  if (initZoom()) return;
  setTimeout(ensureZoom, 250);
}

function setZoomDisabled(d) {
  const zi = document.getElementById("zoomIn");
  const zo = document.getElementById("zoomOut");
  if (zi) zi.disabled = d;
  if (zo) zo.disabled = d;
}

function markZoomUnsupported() {
  setZoomDisabled(true);
  const lab = document.getElementById("zoomLabel");
  if (lab) lab.textContent = "\u2014"; // em dash
  const note = "Native zoom not supported by this camera";
  const zi = document.getElementById("zoomIn");
  const zo = document.getElementById("zoomOut");
  if (zi) zi.title = note;
  if (zo) zo.title = note;
}

function clampZoom(v) { return Math.max(minZoom, Math.min(maxZoom, v)); }

function applyZoom(v) {
  if (!zoomCapable || !zoomTrack) return;
  const nv = clampZoom(v);
  if (nv === currentZoom) return;
  currentZoom = nv;
  updateZoomLabel();
  try {
    const p = zoomTrack.applyConstraints({ advanced: [{ zoom: nv }] });
    if (p && p.catch) p.catch(() => { });
  } catch (e) { }
}

function zoomStep() { return Math.max(stepZoom || 1, (maxZoom - minZoom) / 10); }
function zoomIn() { applyZoom(currentZoom + zoomStep()); }
function zoomOut() { applyZoom(currentZoom - zoomStep()); }

function updateZoomLabel() {
  const el = document.getElementById("zoomLabel");
  if (!el) return;
  const factor = minZoom > 0 ? currentZoom / minZoom : 1;
  el.textContent = factor.toFixed(1) + "\u00d7";
}

function wireZoom() {
  const zi = document.getElementById("zoomIn");
  const zo = document.getElementById("zoomOut");
  if (zi) zi.addEventListener("click", zoomIn);
  if (zo) zo.addEventListener("click", zoomOut);
}

// pinch-to-zoom on the viewfinder (only active once native zoom is detected)
function setupPinch() {
  const el = document.getElementById("stage");
  if (!el) return;
  let startDist = 0, startZoom = 0;
  const dist = (t) =>
    Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  el.addEventListener("touchstart", (e) => {
    if (!zoomCapable) return;
    if (e.touches.length === 2) { startDist = dist(e.touches); startZoom = currentZoom; }
  }, { passive: true });
  el.addEventListener("touchmove", (e) => {
    if (!zoomCapable || startDist <= 0) return;
    if (e.touches.length === 2) {
      e.preventDefault();
      applyZoom(startZoom * (dist(e.touches) / startDist));
    }
  }, { passive: false });
  el.addEventListener("touchend", (e) => { if (e.touches.length < 2) startDist = 0; }, { passive: true });
}

/* ---------- capture + download ---------- */
function wireCapture() {
  const btn = document.getElementById("captureBtn");
  if (btn) btn.addEventListener("click", capturePhoto);
}

function capturePhoto() {
  if (!lastGrid || lastGrid.length === 0) {
    toast("Camera not ready yet");
    return;
  }

  const rows = lastGrid.length;
  const cols = lastGrid[0].length;
  const fontSize = 16;

  const ctx = measureCtx;
  ctx.font = `${fontSize}px ${FONT_STACK}`;
  const cellW = ctx.measureText("M").width;
  const cellH = fontSize;

  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(cols * cellW);
  canvas.height = Math.ceil(rows * cellH);
  const c = canvas.getContext("2d");

  // Circle framing -> crop to a disc with transparent corners
  const circle = currentFraming.shape === "circle";
  if (circle) {
    c.save();
    c.beginPath();
    c.arc(canvas.width / 2, canvas.height / 2,
      Math.min(canvas.width, canvas.height) / 2, 0, Math.PI * 2);
    c.clip();
  }

  c.fillStyle = "#000";
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.fillStyle = ASCII_COLOR;
  c.font = `${fontSize}px ${FONT_STACK}`;
  c.textBaseline = "top";

  for (let j = 0; j < rows; j++) {
    const line = lastGrid[j];
    const y = j * cellH;
    for (let i = 0; i < cols; i++) {
      const ch = line.charAt(i);
      if (ch !== " ") c.fillText(ch, i * cellW, y); // spaces = black background
    }
  }
  if (circle) c.restore();

  // shutter flash
  const flash = document.getElementById("flash");
  if (flash) {
    flash.classList.add("on");
    setTimeout(() => flash.classList.remove("on"), 140);
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const frame = currentFraming.name.replace(/[:/]/g, "x").toLowerCase();
  const font = currentName.replace(/\s+/g, "-").toLowerCase();
  const file = `ascii-${frame}-${font}-${stamp}.png`;
  const a = document.createElement("a");
  a.href = canvas.toDataURL("image/png");
  a.download = file;
  document.body.appendChild(a);
  a.click();
  a.remove();
  toast("Saved " + file);
}

function toast(msg) {
  const t = document.getElementById("toast");
  if (!t) return;
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove("show"), 2400);
}

/* ---------- layout: fit the ASCII grid inside the stage ----------
   Stage padding is read live (getComputedStyle) so the view fits at every
   breakpoint, including the large safe-area insets on notched phones. */
function fitGrid() {
  const stage = document.getElementById("stage");
  if (!stage || !measureCtx || !asciiDiv) return;
  const cs = getComputedStyle(stage);
  const stagePadX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
  const stagePadY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
  const VIEW_PAD = currentFraming.shape === "circle" ? 0 : 16;
  const availW = stage.clientWidth - stagePadX - 2 * VIEW_PAD;
  const availH = stage.clientHeight - stagePadY - 2 * VIEW_PAD;
  if (availW <= 0 || availH <= 0) return;
  const R = currentFraming.ratio;
  // largest box of aspect R that fits the available area
  let innerW, innerH;
  if (R >= 1) { innerW = Math.min(availW, availH * R); innerH = innerW / R; }
  else { innerH = Math.min(availH, availW / R); innerW = innerH * R; }
  const a = charAspect();
  // font size so cols*a*fs ~= innerW and rows*fs ~= innerH (aspect already matches)
  const fs = Math.max(4, Math.floor(Math.min(innerW / (currentCols * a), innerH / currentRows)));
  asciiDiv.style("font-size", fs + "px");
  asciiDiv.style("line-height", fs + "px");
}
