import { strokeToRoughPaths, strokesBounds } from "./rough-render";
import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  COLOR_BY_ID,
  DOODLE_BRUSHES,
  type AuthProvider,
  type DoodleColorId,
  type DoodlePoint,
  type DoodleStroke,
} from "./types";

const SVG_NS = "http://www.w3.org/2000/svg";
const PENDING_STORAGE_KEY = "amber-doodlepad-pending";
const MIN_ZOOM = 0.45;
const MAX_ZOOM = 2.2;

type ToolMode = "draw" | "pan";

interface AuthUser {
  author: string;
  provider: AuthProvider;
}

interface RemoteDoodle {
  id: string;
  author: string;
  provider: AuthProvider;
  stampX: number;
  stampY: number;
  rotation: number;
  colorId: DoodleColorId;
  createdAt: number;
  strokes: DoodleStroke[];
}

interface PendingDraftSnapshot {
  strokes: DoodleStroke[];
  panX: number;
  panY: number;
  zoom: number;
  colorId: DoodleColorId;
  brushIndex: number;
}

interface DoodlepadState {
  mode: ToolMode;
  spacePan: boolean;
  colorId: DoodleColorId;
  brushIndex: number;
  brushWidth: number;
  draftStrokes: DoodleStroke[];
  doodleCount: number;
  renderedIds: Set<string>;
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
  zoom: number;
  pinchStartDist: number;
  pinchStartZoom: number;
  pinchWorldX: number;
  pinchWorldY: number;
  touchPointers: Map<number, { x: number; y: number }>;
  nextSeed: number;
  user: AuthUser | null;
  saving: boolean;
  liveConnected: boolean;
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
    const renderedIds = new Set<string>();
    for (const el of root.querySelectorAll<Element>("[data-doodle-id]")) {
      const id = el.getAttribute("data-doodle-id");
      if (id) renderedIds.add(id);
    }
    state = {
      mode: "draw",
      spacePan: false,
      colorId: "ink",
      brushIndex: 1,
      brushWidth: DOODLE_BRUSHES[1]!.width,
      draftStrokes: initial.draftStrokes,
      doodleCount: initial.doodleCount,
      renderedIds,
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
      zoom: 1,
      pinchStartDist: 0,
      pinchStartZoom: 1,
      pinchWorldX: BOARD_WIDTH / 2,
      pinchWorldY: BOARD_HEIGHT / 2,
      touchPointers: new Map(),
      nextSeed: 1000 + Math.floor(Math.random() * 9000),
      user: null,
      saving: false,
      liveConnected: false,
    };
    states.set(root, state);
  }
  return state;
}

function isPreviewMode(root: HTMLElement): boolean {
  return root.dataset.preview !== "false" || !root.dataset.endpoint;
}

function getEndpoint(root: HTMLElement): string {
  return (root.dataset.endpoint ?? "").replace(/\/+$/, "");
}

function setModalError(root: HTMLElement, message: string | null): void {
  const el = root.querySelector<HTMLElement>("[data-doodlepad-error]");
  if (!el) return;
  if (message) {
    el.textContent = message;
    el.hidden = false;
  } else {
    el.textContent = "";
    el.hidden = true;
  }
}

function setLiveCount(root: HTMLElement, count: number): void {
  const label = root.querySelector<HTMLElement>("[data-doodlepad-live-label]");
  if (!label) return;
  label.textContent = count <= 1 ? "Board open" : `${count} guests doodling`;
}

function syncViewportCanvas(root: HTMLElement): {
  canvas: HTMLCanvasElement;
  dpr: number;
  width: number;
  height: number;
} | null {
  const canvas = root.querySelector<HTMLCanvasElement>("[data-doodlepad-canvas]");
  const sheet = root.querySelector<HTMLElement>("[data-doodlepad-sheet]");
  if (!canvas || !sheet) return null;

  const rect = sheet.getBoundingClientRect();
  const width = Math.max(1, Math.round(rect.width));
  const height = Math.max(1, Math.round(rect.height));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const pixelW = Math.round(width * dpr);
  const pixelH = Math.round(height * dpr);

  if (canvas.width !== pixelW || canvas.height !== pixelH) {
    canvas.width = pixelW;
    canvas.height = pixelH;
  }

  return { canvas, dpr, width, height };
}

function clearLiveCanvas(root: HTMLElement): void {
  const canvas = root.querySelector<HTMLCanvasElement>("[data-doodlepad-canvas]");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
}

function applyTransform(
  root: HTMLElement,
  state: DoodlepadState,
  nextX: number,
  nextY: number,
  nextZoom = state.zoom,
): void {
  const sheet = root.querySelector<HTMLElement>("[data-doodlepad-sheet]");
  const world = root.querySelector<HTMLElement>("[data-doodlepad-world]");
  if (!sheet || !world) return;

  const rect = sheet.getBoundingClientRect();
  const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(nextZoom * 1000) / 1000));
  const scaledW = BOARD_WIDTH * zoom;
  const scaledH = BOARD_HEIGHT * zoom;
  const maxX = Math.max(0, (scaledW - rect.width) / 2);
  const maxY = Math.max(0, (scaledH - rect.height) / 2);

  state.zoom = zoom;
  state.panX = Math.max(-maxX, Math.min(maxX, Math.round(nextX * 10) / 10));
  state.panY = Math.max(-maxY, Math.min(maxY, Math.round(nextY * 10) / 10));

  world.style.setProperty("--pan-x", `${state.panX}px`);
  world.style.setProperty("--pan-y", `${state.panY}px`);
  world.style.setProperty("--zoom", String(state.zoom));

  const recenter = root.querySelector<HTMLButtonElement>("[data-doodlepad-recenter]");
  if (recenter) {
    recenter.hidden = Math.hypot(state.panX, state.panY) < 40 && Math.abs(state.zoom - 1) < 0.04;
  }
}

function setMode(root: HTMLElement, state: DoodlepadState, mode: ToolMode): void {
  state.mode = mode;
  root.dataset.mode = mode;
  for (const btn of root.querySelectorAll<HTMLButtonElement>("[data-doodlepad-mode]")) {
    btn.setAttribute("aria-checked", btn.dataset.doodlepadMode === mode ? "true" : "false");
  }
}

function setBrushByIndex(root: HTMLElement, state: DoodlepadState, index: number): void {
  const clamped = ((index % DOODLE_BRUSHES.length) + DOODLE_BRUSHES.length) % DOODLE_BRUSHES.length;
  const brush = DOODLE_BRUSHES[clamped]!;
  state.brushIndex = clamped;
  state.brushWidth = brush.width;

  for (const btn of root.querySelectorAll<HTMLButtonElement>("[data-doodlepad-brush]")) {
    btn.setAttribute("aria-checked", btn.dataset.doodlepadBrush === brush.id ? "true" : "false");
  }

  const cycleBtn = root.querySelector<HTMLButtonElement>("[data-doodlepad-brush-cycle]");
  const cycleDot = root.querySelector<HTMLElement>("[data-doodlepad-brush-cycle-dot]");
  if (cycleBtn) {
    cycleBtn.setAttribute("aria-label", `Pen thickness: ${brush.label} (tap to cycle)`);
    cycleBtn.title = `${brush.label} (tap to cycle)`;
  }
  if (cycleDot) {
    cycleDot.style.setProperty("--dot-size", `${brush.dotSize}px`);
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

  if (undo) undo.disabled = !hasDraft || state.saving;
  if (clear) clear.disabled = !hasDraft || state.saving;
  if (submit) submit.disabled = !hasDraft || state.saving;
  if (empty) empty.hidden = hasDraft || state.doodleCount > 0;
}

function setModalOpen(root: HTMLElement, open: boolean): void {
  root.dataset.signInOpen = open ? "true" : "false";
  const modal = root.querySelector<HTMLElement>("[data-doodlepad-modal]");
  if (!modal) return;
  modal.hidden = !open;
  if (!open) setModalError(root, null);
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

function appendStampElement(
  root: HTMLElement,
  params: {
    author: string;
    provider: AuthProvider;
    colorId: DoodleColorId;
    stampX: number;
    stampY: number;
    rotation: number;
    fresh: boolean;
    label: string;
  },
): void {
  const stampsLayer = root.querySelector<HTMLElement>("[data-doodlepad-stamps]");
  if (!stampsLayer) return;

  const providerLabel = params.provider === "github" ? "GitHub" : "Google";
  const stamp = document.createElement("div");
  stamp.className = `amber-doodlepad-stamp amber-doodle-ink--${params.colorId}${params.fresh ? " is-fresh" : ""}`;
  stamp.style.setProperty("--stamp-x", `${params.stampX}px`);
  stamp.style.setProperty("--stamp-y", `${params.stampY}px`);
  stamp.style.setProperty("--stamp-rot", `${params.rotation}deg`);
  stamp.title = `Doodle by ${params.author} (${providerLabel} · ${params.label})`;

  const iconWrap = document.createElement("span");
  iconWrap.className = "amber-doodlepad-stamp-icon";
  iconWrap.setAttribute("aria-hidden", "true");
  iconWrap.appendChild(createProviderIcon(params.provider));

  const nameSpan = document.createElement("span");
  nameSpan.className = "amber-doodlepad-stamp-name";
  nameSpan.textContent = params.author;

  stamp.appendChild(iconWrap);
  stamp.appendChild(nameSpan);
  stampsLayer.appendChild(stamp);
}

function renderRemoteDoodle(
  root: HTMLElement,
  state: DoodlepadState,
  doodle: RemoteDoodle,
  fresh: boolean,
): void {
  if (state.renderedIds.has(doodle.id)) return;
  state.renderedIds.add(doodle.id);

  const committedSvg = root.querySelector<SVGSVGElement>("[data-doodlepad-committed]");
  if (committedSvg) {
    const guestGroup = document.createElementNS(SVG_NS, "g");
    guestGroup.setAttribute("class", "amber-doodlepad-guest-group");
    guestGroup.dataset.doodleId = doodle.id;
    for (const stroke of doodle.strokes) {
      guestGroup.appendChild(createRoughStrokeGroup(stroke));
    }
    committedSvg.appendChild(guestGroup);
  }

  appendStampElement(root, {
    author: doodle.author,
    provider: doodle.provider,
    colorId: doodle.colorId,
    stampX: doodle.stampX,
    stampY: doodle.stampY,
    rotation: doodle.rotation,
    fresh,
    label: fresh ? "just now" : "saved",
  });

  state.doodleCount += 1;
  syncControls(root, state);
}

/** Convert screen client coordinates into world board coordinates (accounting for pan + zoom). */
function clientToWorldPoint(
  root: HTMLElement,
  state: DoodlepadState,
  clientX: number,
  clientY: number,
): DoodlePoint {
  const sheet = root.querySelector<HTMLElement>("[data-doodlepad-sheet]");
  if (!sheet) return [BOARD_WIDTH / 2, BOARD_HEIGHT / 2];
  const rect = sheet.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const x = BOARD_WIDTH / 2 + (clientX - cx - state.panX) / state.zoom;
  const y = BOARD_HEIGHT / 2 + (clientY - cy - state.panY) / state.zoom;
  return [
    Math.max(0, Math.min(BOARD_WIDTH, Math.round(x * 10) / 10)),
    Math.max(0, Math.min(BOARD_HEIGHT, Math.round(y * 10) / 10)),
  ];
}

function drawSmoothPolyline(
  ctx: CanvasRenderingContext2D,
  points: DoodlePoint[],
  offset = 0,
): void {
  if (points.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(points[0]![0] + offset, points[0]![1] - offset * 0.7);

  if (points.length === 2) {
    ctx.lineTo(points[1]![0] + offset, points[1]![1] - offset * 0.7);
    ctx.stroke();
    return;
  }

  for (let i = 1; i < points.length - 1; i += 1) {
    const curr = points[i]!;
    const next = points[i + 1]!;
    const wobble = offset ? ((i % 3) - 1) * 0.65 : 0;
    const midX = (curr[0] + next[0]) / 2 + wobble;
    const midY = (curr[1] + next[1]) / 2 - wobble;
    ctx.quadraticCurveTo(curr[0] + wobble, curr[1] - wobble, midX, midY);
  }
  const last = points[points.length - 1]!;
  ctx.lineTo(last[0] + offset, last[1] - offset * 0.7);
  ctx.stroke();
}

function drawLivePreview(
  root: HTMLElement,
  state: DoodlepadState,
  points: DoodlePoint[],
  color: string,
  width: number,
): void {
  const info = syncViewportCanvas(root);
  if (!info) return;
  const { canvas, dpr, width: viewW, height: viewH } = info;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (points.length === 0) return;

  // Map world coordinates directly onto the Retina viewport canvas
  const tx = viewW / 2 + state.panX - (BOARD_WIDTH / 2) * state.zoom;
  const ty = viewH / 2 + state.panY - (BOARD_HEIGHT / 2) * state.zoom;
  ctx.setTransform(dpr * state.zoom, 0, 0, dpr * state.zoom, dpr * tx, dpr * ty);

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

  drawSmoothPolyline(ctx, points, 0);

  // Subtle sketchy echo pass so live strokes already feel hand-drawn
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = Math.max(1, width * 0.65);
  drawSmoothPolyline(ctx, points, 0.85);
  ctx.restore();
}

function showThankYouToast(root: HTMLElement): void {
  const toast = root.querySelector<HTMLElement>("[data-doodlepad-toast]");
  const toastText = root.querySelector<HTMLElement>("[data-doodlepad-toast-text]");
  if (toast && toastText) {
    toastText.textContent = "Thanks for the doodle!";
    toast.hidden = false;
  }
}

function computeDraftMetadata(state: DoodlepadState): {
  stampX: number;
  stampY: number;
  rotation: number;
  colorId: DoodleColorId;
} {
  const primaryColor = state.draftStrokes[state.draftStrokes.length - 1]?.colorId ?? state.colorId;
  const bounds = strokesBounds(state.draftStrokes);
  const rawX = bounds ? bounds.maxX - 10 : BOARD_WIDTH / 2;
  const rawY = bounds ? bounds.maxY + 26 : BOARD_HEIGHT / 2 + 40;
  return {
    stampX: Math.max(96, Math.min(BOARD_WIDTH - 96, Math.round(rawX * 10) / 10)),
    stampY: Math.max(44, Math.min(BOARD_HEIGHT - 44, Math.round(rawY * 10) / 10)),
    rotation: Math.round((Math.random() * 5 - 2.5) * 10) / 10,
    colorId: primaryColor,
  };
}

function savePendingDraft(state: DoodlepadState): void {
  try {
    const snapshot: PendingDraftSnapshot = {
      strokes: state.draftStrokes,
      panX: state.panX,
      panY: state.panY,
      zoom: state.zoom,
      colorId: state.colorId,
      brushIndex: state.brushIndex,
    };
    window.sessionStorage.setItem(PENDING_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota / private mode restrictions.
  }
}

function consumePendingDraft(): PendingDraftSnapshot | null {
  try {
    const raw = window.sessionStorage.getItem(PENDING_STORAGE_KEY);
    if (!raw) return null;
    window.sessionStorage.removeItem(PENDING_STORAGE_KEY);
    const parsed = JSON.parse(raw) as Partial<PendingDraftSnapshot>;
    if (!Array.isArray(parsed.strokes) || parsed.strokes.length === 0) return null;
    return {
      strokes: parsed.strokes,
      panX: typeof parsed.panX === "number" ? parsed.panX : 0,
      panY: typeof parsed.panY === "number" ? parsed.panY : 0,
      zoom: typeof parsed.zoom === "number" ? parsed.zoom : 1,
      colorId:
        typeof parsed.colorId === "string" && parsed.colorId in COLOR_BY_ID
          ? (parsed.colorId as DoodleColorId)
          : "ink",
      brushIndex: typeof parsed.brushIndex === "number" ? parsed.brushIndex : 1,
    };
  } catch {
    return null;
  }
}

/** Local preview-only stamping (Storybook). */
function commitDraftLocally(root: HTMLElement, provider: AuthProvider): void {
  const state = getState(root);
  if (state.draftStrokes.length === 0) {
    setModalOpen(root, false);
    return;
  }

  const author = provider === "github" ? "@alexchen" : "Alex Chen";
  const meta = computeDraftMetadata(state);
  const id = `guest-${Date.now()}`;

  const draftSvg = root.querySelector<SVGSVGElement>("[data-doodlepad-draft]");
  const committedSvg = root.querySelector<SVGSVGElement>("[data-doodlepad-committed]");
  if (draftSvg && committedSvg) {
    const guestGroup = document.createElementNS(SVG_NS, "g");
    guestGroup.setAttribute("class", "amber-doodlepad-guest-group");
    guestGroup.dataset.doodleId = id;
    while (draftSvg.firstChild) {
      guestGroup.appendChild(draftSvg.firstChild);
    }
    committedSvg.appendChild(guestGroup);
  }

  state.renderedIds.add(id);
  appendStampElement(root, {
    author,
    provider,
    colorId: meta.colorId,
    stampX: meta.stampX,
    stampY: meta.stampY,
    rotation: meta.rotation,
    fresh: true,
    label: "just now",
  });

  state.doodleCount += 1;
  state.draftStrokes = [];
  syncControls(root, state);
  setModalOpen(root, false);
  showThankYouToast(root);
}

/** Persist the guest's draft to the Durable Object via POST /doodlepad/doodles. */
async function submitDraftToBackend(root: HTMLElement): Promise<boolean> {
  const state = getState(root);
  if (state.draftStrokes.length === 0 || state.saving) return false;

  const endpoint = getEndpoint(root);
  const meta = computeDraftMetadata(state);

  state.saving = true;
  syncControls(root, state);
  setModalError(root, null);

  try {
    const res = await fetch(`${endpoint}/doodlepad/doodles`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        strokes: state.draftStrokes,
        stampX: meta.stampX,
        stampY: meta.stampY,
        rotation: meta.rotation,
        colorId: meta.colorId,
      }),
    });

    if (res.status === 401) {
      state.user = null;
      return false;
    }

    if (!res.ok) {
      const errData = (await res.json().catch(() => ({}))) as { error?: string };
      setModalError(root, errData.error ?? "Could not save your doodle. Please try again.");
      return false;
    }

    const data = (await res.json()) as { doodle?: RemoteDoodle };
    const draftSvg = root.querySelector<SVGSVGElement>("[data-doodlepad-draft]");
    if (draftSvg) draftSvg.replaceChildren();
    state.draftStrokes = [];

    if (data.doodle) {
      renderRemoteDoodle(root, state, data.doodle, true);
    }

    setModalOpen(root, false);
    showThankYouToast(root);
    return true;
  } catch {
    setModalError(root, "Network error while saving your doodle.");
    return false;
  } finally {
    state.saving = false;
    syncControls(root, state);
  }
}

/** Start Google or GitHub OAuth (same-tab redirect with draft restore on mobile; popup on desktop). */
function launchOAuth(root: HTMLElement, provider: AuthProvider): void {
  const state = getState(root);
  const endpoint = getEndpoint(root);
  const authUrl = `${endpoint}/doodlepad/auth/${provider}?returnOrigin=${encodeURIComponent(window.location.origin)}`;
  const endpointOrigin = new URL(endpoint).origin;

  setModalError(root, null);
  savePendingDraft(state);

  const preferSameTab = window.matchMedia("(pointer: coarse)").matches || window.innerWidth <= 672;

  if (preferSameTab) {
    window.location.assign(authUrl);
    return;
  }

  const width = 520;
  const height = 640;
  const left = Math.round(window.screenX + (window.outerWidth - width) / 2);
  const top = Math.round(window.screenY + (window.outerHeight - height) / 2);
  const popup = window.open(
    authUrl,
    "doodlepad-auth",
    `width=${width},height=${height},left=${left},top=${top},popup=yes`,
  );

  // Fall back to same-tab redirect if popup was blocked
  if (!popup) {
    window.location.assign(authUrl);
    return;
  }

  const onMessage = (event: MessageEvent): void => {
    if (event.origin !== endpointOrigin) return;
    const data = event.data as {
      type?: string;
      ok?: boolean;
      user?: AuthUser | null;
      error?: string | null;
    };
    if (!data || data.type !== "doodlepad:auth") return;

    window.removeEventListener("message", onMessage);
    try {
      window.sessionStorage.removeItem(PENDING_STORAGE_KEY);
    } catch {
      // Ignore storage errors.
    }

    if (!data.ok || !data.user) {
      setModalError(root, data.error ?? "Sign-in was cancelled or failed.");
      return;
    }

    state.user = data.user;
    void submitDraftToBackend(root);
  };

  window.addEventListener("message", onMessage);
}

/** Connect a live (non-Storybook) Doodlepad root to WebSockets + session check + mobile OAuth return. */
function connectLiveBoard(root: HTMLElement): void {
  const state = getState(root);
  if (state.liveConnected || isPreviewMode(root)) return;
  state.liveConnected = true;

  const endpoint = getEndpoint(root);

  // Check if returning from a mobile same-tab OAuth redirect
  const url = new URL(window.location.href);
  const authReturn = url.searchParams.get("doodlepad_auth");
  if (authReturn) {
    url.searchParams.delete("doodlepad_auth");
    window.history.replaceState({}, "", url.pathname + url.search + url.hash);
  }

  const pending = consumePendingDraft();
  if (pending) {
    state.draftStrokes = pending.strokes;
    state.colorId = pending.colorId;
    setBrushByIndex(root, state, pending.brushIndex);
    applyTransform(root, state, pending.panX, pending.panY, pending.zoom);
    const draftSvg = root.querySelector<SVGSVGElement>("[data-doodlepad-draft]");
    if (draftSvg) {
      draftSvg.replaceChildren();
      for (const stroke of pending.strokes) {
        draftSvg.appendChild(createRoughStrokeGroup(stroke));
      }
    }
    syncControls(root, state);
  }

  void fetch(`${endpoint}/doodlepad/auth/me`, { credentials: "include" })
    .then((res) => (res.ok ? (res.json() as Promise<{ user?: AuthUser | null }>) : null))
    .then((data) => {
      if (data?.user) {
        state.user = data.user;
        if (authReturn === "ok" && state.draftStrokes.length > 0) {
          void submitDraftToBackend(root);
        }
      } else if (authReturn === "error") {
        setModalOpen(root, true);
        setModalError(root, "Sign-in was cancelled or failed. Please try again.");
      }
    })
    .catch(() => {
      // Ignore offline/network errors; sign-in modal handles auth when needed.
    });

  const wsUrl = `${endpoint.replace(/^http/, "ws")}/doodlepad/ws`;
  let reconnectDelay = 1000;
  let pingTimer: number | undefined;

  const openSocket = (): void => {
    if (!root.isConnected) return;
    const ws = new WebSocket(wsUrl);

    ws.addEventListener("open", () => {
      reconnectDelay = 1000;
      pingTimer = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "ping" }));
        }
      }, 25_000);
    });

    ws.addEventListener("message", (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as
          | { type: "welcome"; liveCount: number; doodles: RemoteDoodle[] }
          | { type: "presence"; liveCount: number }
          | { type: "doodle"; doodle: RemoteDoodle }
          | { type: "pong" };

        if (msg.type === "welcome") {
          setLiveCount(root, msg.liveCount);
          for (const doodle of msg.doodles) {
            renderRemoteDoodle(root, state, doodle, false);
          }
        } else if (msg.type === "presence") {
          setLiveCount(root, msg.liveCount);
        } else if (msg.type === "doodle") {
          renderRemoteDoodle(root, state, msg.doodle, true);
        }
      } catch {
        // Ignore malformed server frames.
      }
    });

    ws.addEventListener("close", () => {
      if (pingTimer !== undefined) {
        window.clearInterval(pingTimer);
        pingTimer = undefined;
      }
      if (!root.isConnected) return;
      window.setTimeout(openSocket, reconnectDelay);
      reconnectDelay = Math.min(reconnectDelay * 2, 15_000);
    });
  };

  openSocket();
}

function twoFingerMetrics(pointers: Map<number, { x: number; y: number }>): {
  x: number;
  y: number;
  dist: number;
} {
  const [a, b] = Array.from(pointers.values());
  if (!a || !b) return { x: a?.x ?? 0, y: a?.y ?? 0, dist: 1 };
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    dist: Math.max(1, Math.hypot(dx, dy)),
  };
}

let installed = false;

function installDoodlepad(): void {
  if (installed || typeof document === "undefined") return;
  installed = true;

  const initLiveBoards = (): void => {
    for (const root of document.querySelectorAll<HTMLElement>(
      '[data-doodlepad][data-preview="false"]',
    )) {
      connectLiveBoard(root);
    }
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initLiveBoards, { once: true });
  } else {
    initLiveBoards();
  }

  document.addEventListener("pointerdown", (event) => {
    if (!(event.target instanceof HTMLCanvasElement)) return;
    if (!event.target.hasAttribute("data-doodlepad-canvas")) return;

    const root = event.target.closest<HTMLElement>("[data-doodlepad]");
    if (!root || root.dataset.signInOpen === "true") return;

    const state = getState(root);

    // Track touch pointers for two-finger pinch-to-zoom + pan
    if (event.pointerType === "touch") {
      state.touchPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (state.touchPointers.size >= 2) {
        if (state.drawing) {
          state.drawing = false;
          state.activePointerId = null;
          state.activePoints = [];
          clearLiveCanvas(root);
        }
        const metrics = twoFingerMetrics(state.touchPointers);
        const [wx, wy] = clientToWorldPoint(root, state, metrics.x, metrics.y);
        state.panning = true;
        state.pinchStartDist = metrics.dist;
        state.pinchStartZoom = state.zoom;
        state.pinchWorldX = wx;
        state.pinchWorldY = wy;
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
    const pt = clientToWorldPoint(root, state, event.clientX, event.clientY);
    state.activePoints = [pt];

    const empty = root.querySelector<HTMLElement>("[data-doodlepad-empty]");
    if (empty) empty.hidden = true;

    try {
      event.target.setPointerCapture(event.pointerId);
    } catch {
      // Ignore synthetic events without active pointer capture support.
    }

    const color = resolveCanvasColor(root, state.colorId);
    drawLivePreview(root, state, state.activePoints, color, state.brushWidth);
  });

  document.addEventListener("pointermove", (event) => {
    if (!(event.target instanceof HTMLCanvasElement)) return;
    if (!event.target.hasAttribute("data-doodlepad-canvas")) return;

    const root = event.target.closest<HTMLElement>("[data-doodlepad]");
    if (!root) return;
    const state = getState(root);

    // Two-finger pinch-to-zoom + pan anchored at the pinch midpoint
    if (event.pointerType === "touch" && state.touchPointers.has(event.pointerId)) {
      state.touchPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (state.touchPointers.size >= 2 && state.panning) {
        const sheet = root.querySelector<HTMLElement>("[data-doodlepad-sheet]");
        if (!sheet) return;
        const rect = sheet.getBoundingClientRect();
        const metrics = twoFingerMetrics(state.touchPointers);
        const nextZoom = Math.max(
          MIN_ZOOM,
          Math.min(MAX_ZOOM, state.pinchStartZoom * (metrics.dist / state.pinchStartDist)),
        );
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const nextPanX = metrics.x - cx - (state.pinchWorldX - BOARD_WIDTH / 2) * nextZoom;
        const nextPanY = metrics.y - cy - (state.pinchWorldY - BOARD_HEIGHT / 2) * nextZoom;
        applyTransform(root, state, nextPanX, nextPanY, nextZoom);
        return;
      }
    }

    if (state.panning && state.activePointerId === event.pointerId) {
      applyTransform(
        root,
        state,
        state.panOriginX + (event.clientX - state.panStartX),
        state.panOriginY + (event.clientY - state.panStartY),
      );
      return;
    }

    if (!state.drawing || state.activePointerId !== event.pointerId) return;

    const samples =
      typeof event.getCoalescedEvents === "function" ? event.getCoalescedEvents() : [event];
    const list = samples.length > 0 ? samples : [event];
    let added = false;

    for (const sample of list) {
      const pt = clientToWorldPoint(root, state, sample.clientX, sample.clientY);
      const prev = state.activePoints[state.activePoints.length - 1];
      if (prev) {
        const dx = pt[0] - prev[0];
        const dy = pt[1] - prev[1];
        if (dx * dx + dy * dy < 3.5) continue;
      }
      state.activePoints.push(pt);
      added = true;
    }

    if (!added) return;
    const color = resolveCanvasColor(root, state.colorId);
    drawLivePreview(root, state, state.activePoints, color, state.brushWidth);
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
    clearLiveCanvas(root);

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

  // Trackpad scroll pans; Ctrl/Cmd + wheel zooms smoothly around cursor
  document.addEventListener(
    "wheel",
    (event) => {
      if (!(event.target instanceof Element)) return;
      const root = event.target.closest<HTMLElement>("[data-doodlepad]");
      if (!root || root.dataset.signInOpen === "true") return;
      if (event.target.closest(".amber-doodlepad-dock")) return;
      event.preventDefault();

      const state = getState(root);
      if (event.ctrlKey || event.metaKey) {
        const sheet = root.querySelector<HTMLElement>("[data-doodlepad-sheet]");
        if (!sheet) return;
        const rect = sheet.getBoundingClientRect();
        const [wx, wy] = clientToWorldPoint(root, state, event.clientX, event.clientY);
        const factor = Math.exp(-event.deltaY * 0.004);
        const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, state.zoom * factor));
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const nextPanX = event.clientX - cx - (wx - BOARD_WIDTH / 2) * nextZoom;
        const nextPanY = event.clientY - cy - (wy - BOARD_HEIGHT / 2) * nextZoom;
        applyTransform(root, state, nextPanX, nextPanY, nextZoom);
      } else {
        applyTransform(root, state, state.panX - event.deltaX, state.panY - event.deltaY);
      }
    },
    { passive: false },
  );

  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const root = event.target.closest<HTMLElement>("[data-doodlepad]");
    if (!root) return;
    const state = getState(root);

    const modeBtn = event.target.closest<HTMLButtonElement>("[data-doodlepad-mode]");
    if (modeBtn) {
      const mode = modeBtn.dataset.doodlepadMode as ToolMode | undefined;
      if (mode === "draw" || mode === "pan") {
        setMode(root, state, mode);
      }
      return;
    }

    if (event.target.closest("[data-doodlepad-recenter]")) {
      applyTransform(root, state, 0, 0, 1);
      return;
    }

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

    const brush = event.target.closest<HTMLButtonElement>("[data-doodlepad-brush]");
    if (brush) {
      const idx = DOODLE_BRUSHES.findIndex((b) => b.id === brush.dataset.doodlepadBrush);
      if (idx >= 0) {
        setBrushByIndex(root, state, idx);
        if (state.mode === "pan") setMode(root, state, "draw");
      }
      return;
    }

    if (event.target.closest("[data-doodlepad-brush-cycle]")) {
      setBrushByIndex(root, state, state.brushIndex + 1);
      if (state.mode === "pan") setMode(root, state, "draw");
      return;
    }

    if (event.target.closest("[data-doodlepad-undo]")) {
      if (state.draftStrokes.length > 0) {
        state.draftStrokes.pop();
        const draftSvg = root.querySelector<SVGSVGElement>("[data-doodlepad-draft]");
        draftSvg?.lastElementChild?.remove();
        syncControls(root, state);
      }
      return;
    }

    if (event.target.closest("[data-doodlepad-clear]")) {
      state.draftStrokes = [];
      const draftSvg = root.querySelector<SVGSVGElement>("[data-doodlepad-draft]");
      if (draftSvg) draftSvg.replaceChildren();
      syncControls(root, state);
      return;
    }

    if (event.target.closest("[data-doodlepad-submit]")) {
      if (state.draftStrokes.length === 0) return;
      if (!isPreviewMode(root) && state.user) {
        void submitDraftToBackend(root).then((saved) => {
          if (!saved && !state.user) setModalOpen(root, true);
        });
      } else {
        setModalOpen(root, true);
      }
      return;
    }

    if (
      event.target.closest("[data-doodlepad-cancel]") ||
      event.target.hasAttribute("data-doodlepad-modal")
    ) {
      setModalOpen(root, false);
      return;
    }

    const authBtn = event.target.closest<HTMLButtonElement>("[data-doodlepad-auth]");
    if (authBtn) {
      const provider = authBtn.dataset.doodlepadAuth as AuthProvider | undefined;
      if (provider === "google" || provider === "github") {
        if (isPreviewMode(root)) {
          commitDraftLocally(root, provider);
        } else {
          launchOAuth(root, provider);
        }
      }
      return;
    }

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
      applyTransform(root, state, state.panX, state.panY, state.zoom);
    }
  });
}

installDoodlepad();
