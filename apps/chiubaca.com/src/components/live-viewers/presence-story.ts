// Storybook-only interaction layer for the static Presence stories.
// Mirrors the real LiveReaders behaviour without opening a WebSocket.

import { cloudLifetimeMs, cloudStyle, readerToneIndex, readerToneMap, type Reader } from "./types";

const DEMO_NOTES = [
  "Oh, that line about skill stacking really clicked.",
  "Hello from a rainy afternoon on the other side of the world.",
  "I’m bookmarking this section for later.",
  "Love how quiet and calm this page feels.",
  "Funny — I was just thinking about this exact idea earlier today.",
];

interface StoryMeta {
  slug: string;
  ownId: string | null;
  readers: Reader[];
}

const storyWrapper = (target: EventTarget | null): HTMLElement | null => {
  if (!(target instanceof Element)) return null;
  return target.closest<HTMLElement>("[data-presence-story]");
};

const storyRoot = (target: EventTarget | null): HTMLElement | null => {
  const wrapper = storyWrapper(target);
  return wrapper?.querySelector<HTMLElement>(".amber-live-readers") ?? null;
};

const readStoryMeta = (wrapper: HTMLElement | null): StoryMeta => {
  const fallback: StoryMeta = { slug: "story", ownId: null, readers: [] };
  const raw = wrapper?.dataset.storyMeta;
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as Partial<StoryMeta>;
    return {
      slug: typeof parsed.slug === "string" ? parsed.slug : "story",
      ownId: typeof parsed.ownId === "string" ? parsed.ownId : null,
      readers: Array.isArray(parsed.readers) ? parsed.readers : [],
    };
  } catch {
    return fallback;
  }
};

const setComposerOpen = (wrapper: HTMLElement, open: boolean, moveFocus = false): void => {
  const root = wrapper.querySelector<HTMLElement>(".amber-live-readers");
  if (!root) return;

  root.dataset.open = open ? "true" : "false";

  const triggerPane = root.querySelector<HTMLElement>(".amber-live-readers-trigger-pane");
  const composerPane = root.querySelector<HTMLElement>(".amber-live-readers-composer-pane");
  const trigger = root.querySelector<HTMLButtonElement>(".amber-live-readers-trigger");
  const input = root.querySelector<HTMLInputElement>(".amber-live-readers-input");
  const send = root.querySelector<HTMLButtonElement>(".amber-live-readers-send");
  const dismiss = root.querySelector<HTMLButtonElement>(".amber-live-readers-dismiss");

  triggerPane?.setAttribute("aria-hidden", String(open));
  composerPane?.setAttribute("aria-hidden", String(!open));

  if (trigger) {
    trigger.setAttribute("aria-expanded", String(open));
    trigger.tabIndex = open ? -1 : 0;
  }
  if (input) input.tabIndex = open ? 0 : -1;
  if (send) send.tabIndex = open ? 0 : -1;
  if (dismiss) dismiss.tabIndex = open ? 0 : -1;

  if (moveFocus) {
    if (open) {
      input?.focus({ preventScroll: true });
    } else {
      trigger?.focus({ preventScroll: true });
    }
  }
};

const appendCloudMessage = (
  root: HTMLElement,
  {
    readerId,
    name,
    text,
    own,
    tone,
  }: { readerId: string; name: string; text: string; own: boolean; tone?: number },
): void => {
  const sky = root.querySelector<HTMLElement>(".amber-live-readers-sky");
  if (!sky) return;

  const id = `story-cloud-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const resolvedTone = tone ?? readerToneIndex(readerId, own);
  const cloud = document.createElement("p");
  cloud.className = "amber-live-readers-cloud";
  cloud.dataset.own = own ? "true" : "false";
  cloud.dataset.tone = String(resolvedTone);
  cloud.dataset.demoLive = "true";
  cloud.setAttribute("style", cloudStyle(id, text, own));

  const body = document.createElement("span");
  body.className = "amber-live-readers-cloud-text";
  body.textContent = text;
  const author = document.createElement("span");
  author.className = "amber-live-readers-cloud-author";
  author.textContent = own ? "You" : name;

  cloud.appendChild(body);
  cloud.appendChild(author);
  sky.appendChild(cloud);

  window.setTimeout(() => {
    cloud.remove();
  }, cloudLifetimeMs(text));
};

let installed = false;
let demoNoteIndex = 0;

const installPresenceStory = (): void => {
  if (installed || typeof document === "undefined") return;
  installed = true;

  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;

    const trigger = event.target.closest<HTMLButtonElement>(".amber-live-readers-trigger");
    if (trigger) {
      const wrapper = storyWrapper(trigger);
      if (wrapper) setComposerOpen(wrapper, true, true);
      return;
    }

    const dots = event.target.closest<HTMLElement>(".amber-live-readers-dots");
    if (dots) {
      const wrapper = storyWrapper(dots);
      const root = storyRoot(dots);
      if (wrapper && root?.dataset.open !== "true") {
        setComposerOpen(wrapper, true, true);
      }
      return;
    }

    const dismiss = event.target.closest<HTMLButtonElement>(".amber-live-readers-dismiss");
    if (dismiss) {
      const wrapper = storyWrapper(dismiss);
      if (wrapper) setComposerOpen(wrapper, false, true);
      return;
    }

    const demoButton = event.target.closest<HTMLButtonElement>("[data-demo-other-note]");
    if (demoButton) {
      const wrapper = storyWrapper(demoButton);
      const root = storyRoot(demoButton);
      if (!wrapper || !root) return;
      const meta = readStoryMeta(wrapper);
      const others = meta.readers.filter((reader) => reader.id !== meta.ownId);
      if (others.length === 0) return;
      const speaker = others[demoNoteIndex % others.length]!;
      const text = DEMO_NOTES[demoNoteIndex % DEMO_NOTES.length]!;
      const tones = readerToneMap(meta.readers, meta.ownId);
      demoNoteIndex += 1;
      appendCloudMessage(root, {
        readerId: speaker.id,
        name: speaker.name,
        text,
        own: false,
        tone: tones.get(speaker.id),
      });
    }
  });

  document.addEventListener("pointerdown", (event) => {
    if (!(event.target instanceof Node)) return;
    for (const wrapper of document.querySelectorAll<HTMLElement>("[data-presence-story]")) {
      const root = wrapper.querySelector<HTMLElement>(".amber-live-readers");
      if (!root || root.dataset.open !== "true") continue;
      if (root.contains(event.target)) continue;
      if (event.target instanceof Element && event.target.closest("[data-demo-other-note]")) {
        continue;
      }
      const input = root.querySelector<HTMLInputElement>(".amber-live-readers-input");
      if (input && !input.value.trim()) {
        setComposerOpen(wrapper, false, false);
      }
    }
  });

  document.addEventListener("input", (event) => {
    if (!(event.target instanceof HTMLInputElement)) return;
    if (!event.target.classList.contains("amber-live-readers-input")) return;
    const root = storyRoot(event.target);
    const send = root?.querySelector<HTMLButtonElement>(".amber-live-readers-send");
    if (root && send) {
      send.disabled = !event.target.value.trim() || root.dataset.status !== "open";
    }
  });

  document.addEventListener("submit", (event) => {
    if (!(event.target instanceof HTMLFormElement)) return;
    if (!event.target.classList.contains("amber-live-readers-composer")) return;
    event.preventDefault();
    const wrapper = storyWrapper(event.target);
    const root = storyRoot(event.target);
    if (!wrapper || !root || root.dataset.status !== "open") return;
    const input = root.querySelector<HTMLInputElement>(".amber-live-readers-input");
    const text = input?.value.trim();
    if (!input || !text) return;
    const meta = readStoryMeta(wrapper);
    appendCloudMessage(root, {
      readerId: meta.ownId ?? "story-you",
      name: "You",
      text,
      own: true,
    });
    input.value = "";
    const send = root.querySelector<HTMLButtonElement>(".amber-live-readers-send");
    if (send) send.disabled = true;
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    for (const wrapper of document.querySelectorAll<HTMLElement>("[data-presence-story]")) {
      const root = wrapper.querySelector<HTMLElement>(".amber-live-readers");
      if (root?.dataset.open === "true") {
        setComposerOpen(wrapper, false, true);
        break;
      }
    }
  });
};

installPresenceStory();
