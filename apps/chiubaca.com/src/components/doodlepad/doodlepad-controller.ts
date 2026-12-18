import { strokeToRoughPaths, strokesBounds } from "./rough-render";
import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  COLOR_BY_ID,
  type AuthProvider,
  type DoodleColorId,
  type DoodlePoint,
  type DoodleStroke,
} from "./types";

const SVG_NS = "http://www.w3.org/2000/svg";

type ToolMode = "draw" | "pan";

interface DoodlepadState {
  mode: ToolMode;
  spacePan: boolean;
  colorId: DoodleColorId;
  brushWidth: number;
  draftStrokes: DoodleStroke[];
  doodleCount: number;
  drawing: boolean;
  panning: boolean;
  activePointerId: number | null;
  activePoints: DoodlePoint[];
  panStartX: number;
  panStartY: number;
  panOriginX: number;
  panOriginY: number;
  panX: number;
  panY: number;
  touchPointers: Map<number, { x: number; y: number }>;
  nextSeed: number;
}

const states = new WeakMap<HTMLElement, DoodlepadState>();

function parseInitialState(root: HTMLElement): {
  draftStrokes: DoodleStroke[];
  doodleCount: number;
} {
  const raw = root.dataset.initialState;
  if (!raw) return { draftStrokes: [], doodleCount: 0 };
  try {
    const parsed = JSON.parse(raw) as {
      draftStrokes?: DoodleStroke[];
      doodleCount?: number;
    };
    return {
      draftStrokes: Array.isArray(parsed.draftStrokes) ? [...parsed.draftStrokes] : [],
      doodleCount: typeof parsed.doodleCount === "number" ? parsed.doodleCount : 0,
    };
  } catch {
    return { draftStrokes: [], doodleCount: 0 };
  }
}

function getState(root: HTMLElement): DoodlepadState {
  let state = states.get(root);
  if (!state) {
    const initial = parseInitialState(root);
    state = {
      mode: "draw",
      spacePan: false,
      colorId: "ink",
      brushWidth: 3.8,
      draftStrokes: initial.draftStrokes,
      doodleCount: initial.doodleCount,
      drawing: false,
      panning: false,
      activePointerId: null,
      activePoints: [],
      panStartX: 0,
      panStartY: 0,
      panOriginX: 0,
      panOriginY: 0,
      panX: 0,
      panY: 0,
      touchPointers: new Map(),
      nextSeed: 1000 + Math.floor(Math.random() * 9000),
    };
    states.set(root, state);
  }
  return state;
}

function applyPan(root: HTMLElement, state: DoodlepadState, nextX: number, nextY: number): void {
  const sheet = root.querySelector<HTMLElement>("[data-doodlepad-sheet]");
  const world = root.querySelector<HTMLElement>("[data-doodlepad-world]");
  if (!sheet || !world) return;

  const rect = sheet.getBoundingClientRect();
  const maxX = Math.max(0, (BOARD_WIDTH - rect.width) / 2);
  const maxY = Math.max(0, (BOARD_HEIGHT - rect.height) / 2);

  state.panX = Math.max(-maxX, Math.min(maxX, Math.round(nextX)));
  state.panY = Math.max(-maxY, Math.min(maxY, Math.round(nextY)));

  world.style.setProperty("--pan-x", `${state.panX}px`);
  world.style.setProperty("--pan-y", `${state.panY}px`);

  const recenter = root.querySelector<HTMLButtonElement>("[data-doodlepad-recenter]");
  if (recenter) {
    recenter.hidden = Math.hypot(state.panX, state.panY) < 40;
  }
}

function setMode(root: HTMLElement, state: DoodlepadState, mode: ToolMode): void {
  state.mode = mode;
  root.dataset.mode = mode;
  for (const btn of root.querySelectorAll<HTMLButtonElement>("[data-doodlepad-mode]")) {
    btn.setAttribute("aria-checked", btn.dataset.doodlepadMode === mode ? "true" : "false");
  }
}

function resolveCanvasColor(root: HTMLElement, colorId: DoodleColorId): string {
  const swatch = root.querySelector<HTMLElement>(`[data-doodlepad-color="${colorId}"]`);
  if (swatch) {
    const computed = getComputedStyle(swatch).color;
    if (computed) return computed;
  }
  return COLOR_BY_ID[colorId].light;
}

function syncControls(root: HTMLElement, state: DoodlepadState): void {
  const hasDraft = state.draftStrokes.length > 0;
  root.dataset.hasDraft = hasDraft ? "true" : "false";

  const undo = root.querySelector<HTMLButtonElement>("[data-doodlepad-undo]");
  const clear = root.querySelector<HTMLButtonElement>("[data-doodlepad-clear]");
  const submit = root.querySelector<HTMLButtonElement>("[data-doodlepad-submit]");
  const empty = root.querySelector<HTMLElement>("[data-doodlepad-empty]");

  if (undo) undo.disabled = !hasDraft;
  if (clear) clear.disabled = !hasDraft;
  if (submit) submit.disabled = !hasDraft;
  if (empty) empty.hidden = hasDraft || state.doodleCount > 0;
}

function setModalOpen(root: HTMLElement, open: boolean): void {
  root.dataset.signInOpen = open ? "true" : "false";
  const modal = root.querySelector<HTMLElement>("[data-doodlepad-modal]");
  if (!modal) return;
  modal.hidden = !open;
  if (open) {
    const firstBtn = modal.querySelector<HTMLButtonElement>("[data-doodlepad-auth]");
    firstBtn?.focus({ preventScroll: true });
  } else {
    const submit = root.querySelector<HTMLButtonElement>("[data-doodlepad-submit]");
    if (submit && !submit.disabled) submit.focus({ preventScroll: true });
  }
}

function createRoughStrokeGroup(stroke: DoodleStroke): SVGGElement {
  const group = document.createElementNS(SVG_NS, "g");
  group.setAttribute("class", `amber-doodle-ink amber-doodle-ink--${stroke.colorId}`);
  const paths = strokeToRoughPaths(stroke);
  for (const info of paths) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", info.d);
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", String(info.strokeWidth ?? stroke.width));
    path.setAttribute("fill", info.fill && info.fill !== "none" ? "currentColor" : "none");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    group.appendChild(path);
  }
  return group;
}

function createProviderIcon(provider: AuthProvider): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "11");
  svg.setAttribute("height", "11");
  svg.setAttribute("fill", "currentColor");
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute(
    "d",
    provider === "github"
      ? "M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z"
      : "M8.15 6.8v2.74h4.52c-.2 1.18-1.36 3.46-4.52 3.46-2.72 0-4.94-2.25-4.94-5s2.22-5 4.94-5c1.55 0 2.58.66 3.17 1.23l2.16-2.08C12.1.86 10.3.1 8.15.1 3.79.1.25 3.64.25 8s3.54 7.9 7.9 7.9c4.56 0 7.58-3.2 7.58-7.72 0-.52-.06-.92-.13-1.38H8.15Z",
  );
  svg.appendChild(path);
  return svg;
}

function clientToWorldPoint(canvas: HTMLCanvasElement, event: PointerEvent): DoodlePoint {
  const rect = canvas.getBoundingClientRect();
  const x = ((event.clientX - rect.left) / Math.max(1, rect.width)) * BOARD_WIDTH;
  const y = ((event.clientY - rect.top) / Math.max(1, rect.height)) * BOARD_HEIGHT;
  return [
    Math.max(0, Math.min(BOARD_WIDTH, Math.round(x * 10) / 10)),
    Math.max(0, Math.min(BOARD_HEIGHT, Math.round(y * 10) / 10)),
  ];
}

function drawLivePreview(
  canvas: HTMLCanvasElement,
  points: DoodlePoint[],
  color: string,
  width: number,
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (points.length === 0) return;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (points.length === 1) {
    const [x, y] = points[0]!;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(1.8, width * 0.55), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(points[0]![0], points[0]![1]);
  for (let i = 1; i < points.length; i += 1) {
    const [x, y] = points[i]!;
    ctx.lineTo(x, y);
  }
  ctx.stroke();

  ctx.globalAlpha = 0.35;
  ctx.lineWidth = Math.max(1, width * 0.65);
  ctx.beginPath();
  ctx.moveTo(points[0]![0] + 0.9, points[0]![1] - 0.7);
  for (let i = 1; i < points.length; i += 1) {
    const [x, y] = points[i]!;
    const wobble = ((i % 3) - 1) * 0.7;
    ctx.lineTo(x + wobble, y - wobble);
  }
  ctx.stroke();
  ctx.restore();
}

function commitDraftWithStamp(root: HTMLElement, provider: AuthProvider): void {
  const state = getState(root);
  if (state.draftStrokes.length === 0) {
    setModalOpen(root, false);
    return;
  }

  const author = provider === "github" ? "@alexchen" : "Alex Chen";
  const providerLabel = provider === "github" ? "GitHub" : "Google";
  const primaryColor = state.draftStrokes[state.draftStrokes.length - 1]?.colorId ?? state.colorId;
  const bounds = strokesBounds(state.draftStrokes);

  const draftSvg = root.querySelector<SVGSVGElement>("[data-doodlepad-draft]");
  const committedSvg = root.querySelector<SVGSVGElement>("[data-doodlepad-committed]");
  if (draftSvg && committedSvg) {
    const guestGroup = document.createElementNS(SVG_NS, "g");
    guestGroup.setAttribute("class", "amber-doodlepad-guest-group");
    guestGroup.dataset.doodleId = `guest-${Date.now()}`;
    while (draftSvg.firstChild) {
      guestGroup.appendChild(draftSvg.firstChild);
    }
    committedSvg.appendChild(guestGroup);
  }

  const stampsLayer = root.querySelector<HTMLElement>("[data-doodlepad-stamps]");
  if (stampsLayer) {
    const rawX = bounds ? bounds.maxX - 10 : BOARD_WIDTH / 2;
    const rawY = bounds ? bounds.maxY + 26 : BOARD_HEIGHT / 2 + 40;
    const clampedX = Math.max(96, Math.min(BOARD_WIDTH - 96, rawX));
    const clampedY = Math.max(44, Math.min(BOARD_HEIGHT - 44, rawY));
    const rotation = (Math.random() * 5 - 2.5).toFixed(1);

    const stamp = document.createElement("div");
    stamp.className = `amber-doodlepad-stamp amber-doodle-ink--${primaryColor} is-fresh`;
    stamp.style.setProperty("--stamp-x", `${clampedX}px`);
    stamp.style.setProperty("--stamp-y", `${clampedY}px`);
    stamp.style.setProperty("--stamp-rot", `${rotation}deg`);
    stamp.title = `Doodle by ${author} (${providerLabel} · just now)`;

    const iconWrap = document.createElement("span");
    iconWrap.className = "amber-doodlepad-stamp-icon";
    iconWrap.setAttribute("aria-hidden", "true");
    iconWrap.appendChild(createProviderIcon(provider));

    const nameSpan = document.createElement("span");
    nameSpan.className = "amber-doodlepad-stamp-name";
    nameSpan.textContent = author;

    stamp.appendChild(iconWrap);
    stamp.appendChild(nameSpan);
    stampsLayer.appendChild(stamp);
  }

  state.doodleCount += 1;
  state.draftStrokes = [];
  syncControls(root, state);
  setModalOpen(root, false);

  const toast = root.querySelector<HTMLElement>("[data-doodlepad-toast]");
  const toastText = root.querySelector<HTMLElement>("[data-doodlepad-toast-text]");
  if (toast && toastText) {
    toastText.textContent = "Thanks for the doodle!";
    toast.hidden = false;
  }
}

function twoFingerMidpoint(pointers: Map<number, { x: number; y: number }>): {
  x: number;
  y: number;
} {
  let sumX = 0;
  let sumY = 0;
  for (const pt of pointers.values()) {
    sumX += pt.x;
    sumY += pt.y;
  }
  const n = Math.max(1, pointers.size);
  return { x: sumX / n, y: sumY / n };
}

let installed = false;

function installDoodlepad(): void {
  if (installed || typeof document === "undefined") return;
  installed = true;

  document.addEventListener("pointerdown", (event) => {
    if (!(event.target instanceof HTMLCanvasElement)) return;
    if (!event.target.hasAttribute("data-doodlepad-canvas")) return;

    const root = event.target.closest<HTMLElement>("[data-doodlepad]");
    if (!root || root.dataset.signInOpen === "true") return;

    const state = getState(root);

    // Track touch pointers for two-finger panning
    if (event.pointerType === "touch") {
      state.touchPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (state.touchPointers.size >= 2) {
        // Cancel any in-progress single-finger stroke and switch to smooth two-finger pan
        if (state.drawing) {
          state.drawing = false;
          state.activePoints = [];
          const ctx = event.target.getContext("2d");
          ctx?.clearRect(0, 0, event.target.width, event.target.height);
        }
        const mid = twoFingerMidpoint(state.touchPointers);
        state.panning = true;
        state.panStartX = mid.x;
        state.panStartY = mid.y;
        state.panOriginX = state.panX;
        state.panOriginY = state.panY;
        root.dataset.panning = "true";
        return;
      }
    }

    const shouldPan =
      state.mode === "pan" ||
      state.spacePan ||
      (event.pointerType === "mouse" && event.button === 1);

    if (shouldPan) {
      event.preventDefault();
      state.panning = true;
      state.activePointerId = event.pointerId;
      state.panStartX = event.clientX;
      state.panStartY = event.clientY;
      state.panOriginX = state.panX;
      state.panOriginY = state.panY;
      root.dataset.panning = "true";
      try {
        event.target.setPointerCapture(event.pointerId);
      } catch {
        // Ignore synthetic events without active pointer capture support.
      }
      return;
    }

    if (event.button !== 0 && event.pointerType === "mouse") return;

    state.drawing = true;
    state.activePointerId = event.pointerId;
    const pt = clientToWorldPoint(event.target, event);
    state.activePoints = [pt];

    const empty = root.querySelector<HTMLElement>("[data-doodlepad-empty]");
    if (empty) empty.hidden = true;

    try {
      event.target.setPointerCapture(event.pointerId);
    } catch {
      // Ignore synthetic events without active pointer capture support.
    }

    const color = resolveCanvasColor(root, state.colorId);
    drawLivePreview(event.target, state.activePoints, color, state.brushWidth);
  });

  document.addEventListener("pointermove", (event) => {
    if (!(event.target instanceof HTMLCanvasElement)) return;
    if (!event.target.hasAttribute("data-doodlepad-canvas")) return;

    const root = event.target.closest<HTMLElement>("[data-doodlepad]");
    if (!root) return;
    const state = getState(root);

    // Two-finger touch pan
    if (event.pointerType === "touch" && state.touchPointers.has(event.pointerId)) {
      state.touchPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (state.touchPointers.size >= 2 && state.panning) {
        const mid = twoFingerMidpoint(state.touchPointers);
        applyPan(
          root,
          state,
          state.panOriginX + (mid.x - state.panStartX),
          state.panOriginY + (mid.y - state.panStartY),
        );
        return;
      }
    }

    if (state.panning && state.activePointerId === event.pointerId) {
      applyPan(
        root,
        state,
        state.panOriginX + (event.clientX - state.panStartX),
        state.panOriginY + (event.clientY - state.panStartY),
      );
      return;
    }

    if (!state.drawing || state.activePointerId !== event.pointerId) return;

    const pt = clientToWorldPoint(event.target, event);
    const prev = state.activePoints[state.activePoints.length - 1];
    if (prev) {
      const dx = pt[0] - prev[0];
      const dy = pt[1] - prev[1];
      if (dx * dx + dy * dy < 4) return;
    }
    state.activePoints.push(pt);

    const color = resolveCanvasColor(root, state.colorId);
    drawLivePreview(event.target, state.activePoints, color, state.brushWidth);
  });

  const finishPointer = (event: PointerEvent): void => {
    if (!(event.target instanceof HTMLCanvasElement)) return;
    if (!event.target.hasAttribute("data-doodlepad-canvas")) return;

    const root = event.target.closest<HTMLElement>("[data-doodlepad]");
    if (!root) return;
    const state = getState(root);

    if (event.pointerType === "touch") {
      state.touchPointers.delete(event.pointerId);
      if (state.touchPointers.size < 2 && state.panning && state.activePointerId === null) {
        state.panning = false;
        delete root.dataset.panning;
      }
    }

    if (state.panning && state.activePointerId === event.pointerId) {
      state.panning = false;
      state.activePointerId = null;
      delete root.dataset.panning;
      return;
    }

    if (!state.drawing || state.activePointerId !== event.pointerId) return;

    state.drawing = false;
    state.activePointerId = null;

    const ctx = event.target.getContext("2d");
    ctx?.clearRect(0, 0, event.target.width, event.target.height);

    if (state.activePoints.length > 0) {
      const stroke: DoodleStroke = {
        colorId: state.colorId,
        width: state.brushWidth,
        seed: state.nextSeed++,
        points: state.activePoints,
      };
      state.draftStrokes.push(stroke);
      const draftSvg = root.querySelector<SVGSVGElement>("[data-doodlepad-draft]");
      draftSvg?.appendChild(createRoughStrokeGroup(stroke));
    }

    state.activePoints = [];
    syncControls(root, state);
  };

  document.addEventListener("pointerup", finishPointer);
  document.addEventListener("pointercancel", finishPointer);

  // Two-finger trackpad scroll / mouse wheel pans the board smoothly
  document.addEventListener(
    "wheel",
    (event) => {
      if (!(event.target instanceof Element)) return;
      const root = event.target.closest<HTMLElement>("[data-doodlepad]");
      if (!root || root.dataset.signInOpen === "true") return;
      if (event.target.closest(".amber-doodlepad-dock")) return;
      event.preventDefault();
      const state = getState(root);
      applyPan(root, state, state.panX - event.deltaX, state.panY - event.deltaY);
    },
    { passive: false },
  );

  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const root = event.target.closest<HTMLElement>("[data-doodlepad]");
    if (!root) return;
    const state = getState(root);

    // Draw / Pan mode toggle
    const modeBtn = event.target.closest<HTMLButtonElement>("[data-doodlepad-mode]");
    if (modeBtn) {
      const mode = modeBtn.dataset.doodlepadMode as ToolMode | undefined;
      if (mode === "draw" || mode === "pan") {
        setMode(root, state, mode);
      }
      return;
    }

    // Re-center board
    if (event.target.closest("[data-doodlepad-recenter]")) {
      applyPan(root, state, 0, 0);
      return;
    }

    // Colour palette selection (also switches back to Draw mode if currently Panning)
    const swatch = event.target.closest<HTMLButtonElement>("[data-doodlepad-color]");
    if (swatch) {
      const colorId = swatch.dataset.doodlepadColor as DoodleColorId | undefined;
      if (colorId && colorId in COLOR_BY_ID) {
        state.colorId = colorId;
        for (const btn of root.querySelectorAll<HTMLButtonElement>("[data-doodlepad-color]")) {
          btn.setAttribute("aria-checked", btn === swatch ? "true" : "false");
        }
        if (state.mode === "pan") setMode(root, state, "draw");
      }
      return;
    }

    // Brush size selection
    const brush = event.target.closest<HTMLButtonElement>("[data-doodlepad-brush]");
    if (brush) {
      const width = Number(brush.dataset.width);
      if (Number.isFinite(width) && width > 0) {
        state.brushWidth = width;
        for (const btn of root.querySelectorAll<HTMLButtonElement>("[data-doodlepad-brush]")) {
          btn.setAttribute("aria-checked", btn === brush ? "true" : "false");
        }
        if (state.mode === "pan") setMode(root, state, "draw");
      }
      return;
    }

    // Undo last draft stroke
    if (event.target.closest("[data-doodlepad-undo]")) {
      if (state.draftStrokes.length > 0) {
        state.draftStrokes.pop();
        const draftSvg = root.querySelector<SVGSVGElement>("[data-doodlepad-draft]");
        draftSvg?.lastElementChild?.remove();
        syncControls(root, state);
      }
      return;
    }

    // Clear all draft strokes
    if (event.target.closest("[data-doodlepad-clear]")) {
      state.draftStrokes = [];
      const draftSvg = root.querySelector<SVGSVGElement>("[data-doodlepad-draft]");
      if (draftSvg) draftSvg.replaceChildren();
      syncControls(root, state);
      return;
    }

    // Open sign-in modal
    if (event.target.closest("[data-doodlepad-submit]")) {
      if (state.draftStrokes.length > 0) {
        setModalOpen(root, true);
      }
      return;
    }

    // Close sign-in modal via cancel button or backdrop click
    if (
      event.target.closest("[data-doodlepad-cancel]") ||
      event.target.hasAttribute("data-doodlepad-modal")
    ) {
      setModalOpen(root, false);
      return;
    }

    // Sign in with Google or GitHub -> stamp doodle on the board
    const authBtn = event.target.closest<HTMLButtonElement>("[data-doodlepad-auth]");
    if (authBtn) {
      const provider = authBtn.dataset.doodlepadAuth as AuthProvider | undefined;
      if (provider === "google" || provider === "github") {
        commitDraftWithStamp(root, provider);
      }
      return;
    }

    // Dismiss toast and draw another
    if (event.target.closest("[data-doodlepad-again]")) {
      const toast = root.querySelector<HTMLElement>("[data-doodlepad-toast]");
      if (toast) toast.hidden = true;
    }
  });

  document.addEventListener("keydown", (event) => {
    const active = document.activeElement;
    if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) return;

    if (event.key === "Escape") {
      for (const root of document.querySelectorAll<HTMLElement>(
        '[data-doodlepad][data-sign-in-open="true"]',
      )) {
        setModalOpen(root, false);
        break;
      }
      return;
    }

    if (event.code === "Space" && !event.repeat) {
      for (const root of document.querySelectorAll<HTMLElement>("[data-doodlepad]")) {
        if (root.dataset.signInOpen === "true") continue;
        const state = getState(root);
        state.spacePan = true;
        root.dataset.spacePan = "true";
      }
      return;
    }

    if (event.key === "h" || event.key === "H") {
      for (const root of document.querySelectorAll<HTMLElement>("[data-doodlepad]")) {
        if (root.dataset.signInOpen === "true") continue;
        setMode(root, getState(root), "pan");
      }
      return;
    }

    if (event.key === "d" || event.key === "D") {
      for (const root of document.querySelectorAll<HTMLElement>("[data-doodlepad]")) {
        if (root.dataset.signInOpen === "true") continue;
        setMode(root, getState(root), "draw");
      }
    }
  });

  document.addEventListener("keyup", (event) => {
    if (event.code !== "Space") return;
    for (const root of document.querySelectorAll<HTMLElement>("[data-doodlepad]")) {
      const state = getState(root);
      state.spacePan = false;
      delete root.dataset.spacePan;
    }
  });

  window.addEventListener("resize", () => {
    for (const root of document.querySelectorAll<HTMLElement>("[data-doodlepad]")) {
      const state = getState(root);
      applyPan(root, state, state.panX, state.panY);
    }
  });
}

installDoodlepad();
