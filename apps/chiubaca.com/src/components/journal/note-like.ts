export const NOTE_LIKES_EVENT = "amber:note-likes";

export interface NoteLikesEventDetail {
  slug: string;
  count: number;
}

const VOTER_STORAGE_KEY = "amber-note-voter-v1";
const VOTER_ID_PATTERN = /^[a-zA-Z0-9_-]{8,80}$/;

const randomVoterId = (): string => {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    // Fall through to getRandomValues.
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }
  return `voter-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
};

const readVoterId = (): string => {
  try {
    const existing = localStorage.getItem(VOTER_STORAGE_KEY);
    if (existing && VOTER_ID_PATTERN.test(existing)) return existing;
  } catch {
    // Storage may be unavailable in private or restricted contexts.
  }
  const created = randomVoterId();
  try {
    localStorage.setItem(VOTER_STORAGE_KEY, created);
  } catch {
    // In-memory id still works for this page view.
  }
  return created;
};

const resolveHttpEndpoint = (endpoint: string | undefined): string => {
  const configured = endpoint?.trim();
  if (configured) {
    return configured
      .replace(/^wss:\/\//i, "https://")
      .replace(/^ws:\/\//i, "http://")
      .replace(/\/+$/, "");
  }
  if (typeof window === "undefined") return "https://live-viewers.chiubaca.com";
  const { hostname, protocol } = window.location;
  if (hostname === "chiubaca.com" || hostname.endsWith(".chiubaca.com")) {
    return "https://live-viewers.chiubaca.com";
  }
  return `${protocol === "https:" ? "https" : "http"}://${hostname}:1337`;
};

const parseLikesPayload = (value: unknown): { count: number; liked: boolean } | undefined => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  if (typeof record.count !== "number" || !Number.isFinite(record.count)) return undefined;
  if (typeof record.liked !== "boolean") return undefined;
  return { count: Math.max(0, Math.floor(record.count)), liked: record.liked };
};

const applyButtonState = (
  button: HTMLButtonElement,
  count: number | null,
  liked: boolean,
): void => {
  const countLabel = count === null ? "–" : count.toLocaleString();
  button.dataset.count = count === null ? "" : String(count);
  button.setAttribute("aria-pressed", String(liked));
  button.setAttribute(
    "aria-label",
    liked
      ? `Unlike this note (${countLabel} ${count === 1 ? "like" : "likes"})`
      : `Like this note (${countLabel} ${count === 1 ? "like" : "likes"})`,
  );
  button.classList.toggle("is-liked", liked);

  const labelEl = button.querySelector<HTMLElement>(".amber-note-like-label");
  if (labelEl) labelEl.textContent = liked ? "Liked" : "Like";

  const countEl = button.querySelector<HTMLElement>(".amber-note-like-count");
  if (countEl) countEl.textContent = countLabel;
};

const readButtonCount = (button: HTMLButtonElement): number | null => {
  const raw = button.dataset.count;
  if (raw === undefined || raw === "") return null;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : null;
};

const pulseTimers = new WeakMap<HTMLButtonElement, number>();

const triggerPulse = (button: HTMLButtonElement): void => {
  button.classList.remove("is-pulsing");
  requestAnimationFrame(() => button.classList.add("is-pulsing"));
  const existing = pulseTimers.get(button);
  if (existing !== undefined) window.clearTimeout(existing);
  pulseTimers.set(
    button,
    window.setTimeout(() => {
      button.classList.remove("is-pulsing");
      pulseTimers.delete(button);
    }, 420),
  );
};

const initNoteLikeButton = (button: HTMLButtonElement): void => {
  if (button.dataset.likeBound === "true") return;
  button.dataset.likeBound = "true";

  const isPreview = button.dataset.preview === "true";
  const slug = button.dataset.slug ?? "";
  const endpoint = button.dataset.endpoint || undefined;

  if (!isPreview && slug) {
    const voterId = readVoterId();
    const url = `${resolveHttpEndpoint(endpoint)}/likes/${encodeURIComponent(slug)}?voter=${encodeURIComponent(voterId)}`;
    fetch(url)
      .then((response) => (response.ok ? response.json() : undefined))
      .then((payload) => {
        const parsed = parseLikesPayload(payload);
        if (!parsed) return;
        applyButtonState(button, parsed.count, parsed.liked);
      })
      .catch(() => {
        // Keep button usable even if initial fetch fails.
      });
  }
};

const handleNoteLikeClick = async (button: HTMLButtonElement): Promise<void> => {
  if (button.disabled) return;
  const isPreview = button.dataset.preview === "true";
  const slug = button.dataset.slug ?? "";
  const endpoint = button.dataset.endpoint || undefined;

  const previousCount = readButtonCount(button);
  const previousLiked = button.getAttribute("aria-pressed") === "true";
  const nextLiked = !previousLiked;
  const nextCount = Math.max(0, (previousCount ?? 0) + (nextLiked ? 1 : -1));

  applyButtonState(button, nextCount, nextLiked);
  if (nextLiked) triggerPulse(button);
  else button.classList.remove("is-pulsing");

  if (isPreview || !slug) return;

  button.disabled = true;
  try {
    const voterId = readVoterId();
    const response = await fetch(
      `${resolveHttpEndpoint(endpoint)}/likes/${encodeURIComponent(slug)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ voterId }),
      },
    );
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const parsed = parseLikesPayload(await response.json());
    if (parsed) {
      applyButtonState(button, parsed.count, parsed.liked);
    }
  } catch {
    applyButtonState(button, previousCount, previousLiked);
  } finally {
    button.disabled = false;
  }
};

const initAllNoteLikeButtons = (): void => {
  document
    .querySelectorAll<HTMLButtonElement>("button.amber-note-like")
    .forEach(initNoteLikeButton);
};

if (typeof document !== "undefined") {
  const globalKey = "__amberNoteLikeInstalled";
  const win = window as unknown as Record<string, boolean>;
  if (!win[globalKey]) {
    win[globalKey] = true;

    document.addEventListener("click", (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const button = target.closest<HTMLButtonElement>("button.amber-note-like");
      if (!button) return;
      void handleNoteLikeClick(button);
    });

    window.addEventListener(NOTE_LIKES_EVENT, (event) => {
      const detail = (event as CustomEvent<NoteLikesEventDetail>).detail;
      if (!detail || typeof detail.slug !== "string" || typeof detail.count !== "number") return;
      const nextCount = Math.max(0, Math.floor(detail.count));
      document.querySelectorAll<HTMLButtonElement>("button.amber-note-like").forEach((button) => {
        if (button.dataset.preview === "true" || button.dataset.slug !== detail.slug) return;
        const liked = button.getAttribute("aria-pressed") === "true";
        applyButtonState(button, nextCount, liked);
      });
    });

    document.addEventListener("astro:page-load", initAllNoteLikeButtons);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAllNoteLikeButtons, { once: true });
  } else {
    initAllNoteLikeButtons();
  }
}
