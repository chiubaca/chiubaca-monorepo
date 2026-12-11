// Curved hand-drawn pointer that leans back towards the referenced line.
const POINTER_SVG = `<svg class="amber-sidenote-arrow" viewBox="0 0 28 14" aria-hidden="true" focusable="false"><path d="M26 9C19 10 12 8 4 5"/><path d="M9 2C6 4 4 5 2 5c2 2 4 4 6 6"/></svg>`;

const TURNS = [-0.8, 0.55, -0.45, 0.75];
const MIN_GAP = 14;

/** Compute non-overlapping vertical offsets for margin sidenotes. */
export function stackSidenotes(
  desiredTops: readonly number[],
  heights: readonly number[],
  gap = MIN_GAP,
): number[] {
  const placed: number[] = [];
  let floor = 0;
  for (let i = 0; i < desiredTops.length; i++) {
    const top = Math.max(desiredTops[i], floor);
    placed.push(top);
    floor = top + heights[i] + gap;
  }
  return placed;
}

export function registerSidenotes() {
  if (typeof window === "undefined" || customElements.get("amber-sidenotes")) return;

  // Pulls Markdown footnotes and .amber-margin-note asides into the right
  // margin as handwritten sidenotes on wide screens, while keeping the bottom
  // .footnotes list and inline mobile asides intact for narrow screens and
  // pages without JavaScript.
  class AmberSidenotes extends HTMLElement {
    private observer?: ResizeObserver;
    private entries: { anchor: HTMLElement; aside: HTMLElement; isInlineAside?: boolean }[] = [];

    connectedCallback() {
      const prose = this.querySelector<HTMLElement>(".amber-prose");
      if (!prose || prose.hasAttribute("data-sidenotes")) return;

      const refs = [...prose.querySelectorAll<HTMLAnchorElement>("a[data-footnote-ref]")];
      const inlineAsides = [...prose.querySelectorAll<HTMLElement>("aside.amber-margin-note")];
      if (refs.length === 0 && inlineAsides.length === 0) return;

      const seen = new Set<string>();
      const container = document.createElement("div");
      container.className = "amber-sidenotes-layer";
      let count = 0;

      for (const ref of refs) {
        const href = ref.getAttribute("href");
        if (!href?.startsWith("#")) continue;
        const targetId = href.slice(1);
        if (seen.has(targetId)) continue;

        const source = prose.querySelector<HTMLElement>(`#${CSS.escape(targetId)}`);
        if (!source) continue;
        seen.add(targetId);
        count++;

        const clone = source.cloneNode(true) as HTMLElement;
        for (const backref of clone.querySelectorAll("[data-footnote-backref]")) {
          backref.remove();
        }
        const label = ref.textContent?.trim() || String(seen.size);

        const aside = document.createElement("aside");
        aside.className = "amber-sidenote";
        aside.dataset.forFootnote = targetId;
        aside.setAttribute("aria-label", `Margin note ${label}`);
        aside.style.setProperty("--amber-sidenote-turn", `${TURNS[(count - 1) % TURNS.length]}deg`);

        const body = document.createElement("div");
        body.className = "amber-sidenote-body";
        body.innerHTML = clone.innerHTML.trim();

        const marker = document.createElement("span");
        marker.className = "amber-sidenote-num";
        marker.textContent = `${label}.`;

        aside.innerHTML = POINTER_SVG;
        aside.append(marker, body);
        container.append(aside);

        const activate = () => {
          aside.classList.add("is-active");
          ref.classList.add("is-sidenote-active");
        };
        const deactivate = () => {
          aside.classList.remove("is-active");
          ref.classList.remove("is-sidenote-active");
        };

        ref.addEventListener("pointerenter", activate);
        ref.addEventListener("pointerleave", deactivate);
        ref.addEventListener("focus", activate);
        ref.addEventListener("blur", deactivate);
        aside.addEventListener("pointerenter", activate);
        aside.addEventListener("pointerleave", deactivate);

        this.entries.push({ anchor: ref, aside });
      }

      for (const aside of inlineAsides) {
        const anchor = (aside.previousElementSibling as HTMLElement | null) ?? aside;
        count++;
        aside.style.setProperty("--amber-sidenote-turn", `${TURNS[(count - 1) % TURNS.length]}deg`);
        if (!aside.querySelector(".amber-sidenote-arrow")) {
          aside.insertAdjacentHTML("afterbegin", POINTER_SVG);
        }
        this.entries.push({ anchor, aside, isInlineAside: true });
      }

      if (this.entries.length === 0) return;

      if (container.childElementCount > 0) prose.append(container);
      prose.dataset.sidenotes = "";

      const layout = () => {
        const proseTop = prose.getBoundingClientRect().top;
        // Sort by document order of the anchor so footnotes and inline asides stack naturally.
        const ordered = [...this.entries].sort(
          (a, b) => a.anchor.getBoundingClientRect().top - b.anchor.getBoundingClientRect().top,
        );
        const desired = ordered.map(({ anchor }) => {
          const rect = anchor.getBoundingClientRect();
          return Math.max(0, Math.round(rect.top - proseTop - 4));
        });
        const heights = ordered.map(({ aside }) => aside.offsetHeight || 48);
        const tops = stackSidenotes(desired, heights);
        ordered.forEach(({ aside }, index) => {
          aside.style.insetBlockStart = `${tops[index]}px`;
        });
      };

      this.observer = new ResizeObserver(layout);
      this.observer.observe(prose);
      void document.fonts?.ready.then(layout);
      layout();
    }

    disconnectedCallback() {
      this.observer?.disconnect();
    }
  }

  customElements.define("amber-sidenotes", AmberSidenotes);
}

registerSidenotes();
