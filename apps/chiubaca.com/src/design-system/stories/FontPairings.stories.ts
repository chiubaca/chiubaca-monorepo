import type { Meta, StoryObj } from "../../../.storybook/types";
import { scribbleSvg } from "../scribbles";
import { content, markup, reviewPage } from "./review";

const meta = {
  title: "Foundations/Font Pairings",
  parameters: { renderer: "html", controls: { disable: true } },
} satisfies Meta;

export default meta;
type Story = StoryObj;

interface FontPairing {
  id: string;
  label: string;
  tag: string;
  editorial: string;
  interface: string;
  hand: string;
  handSize: string;
  editorialVariation?: string;
  readingVariation?: string;
  interfaceVariation?: string;
  summary: string;
  why: string;
}

const pairings: FontPairing[] = [
  {
    id: "soft-letterpress",
    label: "Current · Soft Letterpress",
    tag: "Selected",
    editorial: "Fraunces",
    interface: "Bricolage Grotesque",
    hand: "Nanum Pen Script",
    handSize: "1.55rem",
    editorialVariation: '"SOFT" 70, "WONK" 1',
    readingVariation: '"SOFT" 22, "WONK" 1',
    summary: "Fraunces (SOFT/WONK) + Bricolage Grotesque + Nanum Pen Script",
    why: "Self-hosted as the active Amber Journal trio. Undercase Type’s wonky soft-serif shifts optically from ink-trap display warmth to crisp book reading, grounded by Mathieu Triay’s quirky grotesque and juicy pen handwriting.",
  },
  {
    id: "amber-original",
    label: "Previous · Amber Original",
    tag: "Original",
    editorial: "Newsreader",
    interface: "DM Sans",
    hand: "Reenie Beanie",
    handSize: "1.625rem",
    summary: "Newsreader + DM Sans + Reenie Beanie",
    why: "The original baseline, kept for comparison. Calm newspaper serif paired with a neutral geometric sans and scratchy ballpoint margin notes.",
  },
  {
    id: "literary-zine",
    label: "02 · Literary Zine",
    tag: "Indie print",
    editorial: "Piazzolla",
    interface: "Recursive",
    hand: "Beth Ellen",
    handSize: "1.15rem",
    interfaceVariation: '"CASL" 0.55',
    summary: "Piazzolla + Recursive (Casual) + Beth Ellen",
    why: "Huerta Tipográfica’s chiseled Buenos Aires reading serif with sculptural italics, paired with Arrow Type’s brush-inflected Casual sans and raw, intimate handwritten notes.",
  },
  {
    id: "fieldbook-revival",
    label: "03 · Fieldbook Revival",
    tag: "Quietly eccentric",
    editorial: "Petrona",
    interface: "Spline Sans",
    hand: "Give You Glory",
    handSize: "1.25rem",
    summary: "Petrona + Spline Sans + Give You Glory",
    why: "Ringo Seeber’s wedge-serifed Argentine book face — open counters with subtle quirks — paired with Eben Sorkin’s softened grotesque and an upright, bouncy pencil scrawl.",
  },
];

// Soft Letterpress is self-hosted in fonts.css; reference pairings load from Google Fonts here only.
const googleFontsHref =
  "https://fonts.googleapis.com/css2?" +
  [
    "family=Newsreader:ital,opsz,wght@0,6..72,400..600;1,6..72,400..600",
    "family=DM+Sans:wght@400..600",
    "family=Reenie+Beanie",
    "family=Piazzolla:ital,opsz,wght@0,8..30,400..600;1,8..30,400..600",
    "family=Recursive:CASL,wght@0..1,400..600",
    "family=Beth+Ellen",
    "family=Petrona:ital,wght@0,400..600;1,400..600",
    "family=Spline+Sans:wght@400..600",
    "family=Give+You+Glory",
  ].join("&") +
  "&display=swap";

function loadPairingFonts() {
  if (document.getElementById("amber-pairing-candidates")) return;
  const link = document.createElement("link");
  link.id = "amber-pairing-candidates";
  link.rel = "stylesheet";
  link.href = googleFontsHref;
  document.head.append(link);
}

function pairingStyle(pairing: FontPairing, keepReenie: boolean): string {
  const handFamily = keepReenie ? "Reenie Beanie" : pairing.hand;
  const handSize = keepReenie ? "1.625rem" : pairing.handSize;
  const vars = [
    `--amber-font-editorial:'${pairing.editorial}', Georgia, serif`,
    `--amber-font-interface:'${pairing.interface}', system-ui, sans-serif`,
    `--amber-font-hand:'${handFamily}', cursive`,
    `--amber-font-size-hand:${handSize}`,
    `--ds-editorial-settings:${pairing.editorialVariation ?? "normal"}`,
    `--ds-reading-settings:${pairing.readingVariation ?? "normal"}`,
    `--ds-interface-settings:${pairing.interfaceVariation ?? "normal"}`,
  ];
  return vars.join(";");
}

function renderCard(pairing: FontPairing, keepReenie: boolean, active: boolean): string {
  const handName = keepReenie ? "Reenie Beanie (kept)" : pairing.hand;
  return `
    <article
      class="ds-pairing-card${active ? " is-active" : ""}"
      data-pairing="${pairing.id}"
      style="${pairingStyle(pairing, keepReenie)}"
    >
      <header class="ds-pairing-head">
        <div>
          <span class="ds-pairing-tag">${pairing.tag}</span>
          <h3>${pairing.label}</h3>
        </div>
        <button type="button" class="ds-pairing-select" data-select-pairing="${pairing.id}">
          ${active ? "Reading below" : "Read full specimen"}
        </button>
      </header>
      <p class="ds-pairing-meta">
        <span><strong>Editorial:</strong> ${pairing.editorial}</span>
        <span><strong>Interface:</strong> ${pairing.interface}</span>
        <span><strong>Hand:</strong> ${handName}</span>
      </p>
      <p class="ds-pairing-why">${pairing.why}</p>

      <div class="ds-pairing-preview">
        <div class="ds-pairing-bar">
          <a class="amber-wordmark" href="#pairing-${pairing.id}">chiubaca<span class="amber-wordmark-dot">.</span>${scribbleSvg("swash")}</a>
          <nav aria-label="${pairing.label} sample navigation">
            <a href="#pairing-${pairing.id}" aria-current="page">Writing${scribbleSvg("underline")}</a>
            <a href="#pairing-${pairing.id}">Notes${scribbleSvg("underline")}</a>
          </nav>
        </div>

        <p class="amber-eyebrow">Learning &amp; making</p>
        <h4 class="ds-pairing-title">
          <a href="#pairing-${pairing.id}"><span class="amber-route">Everything I’ve built with AI this year</span></a>
        </h4>
        <p class="ds-pairing-summary">Useful, playful things made in the small hours between parenting and everything else.</p>
        <p class="ds-pairing-caption">18 Jul 2026 · 6 min read</p>

        <ul class="amber-note-tags" aria-label="${pairing.label} tags">
          <li><a href="#pairing-${pairing.id}"><span class="amber-tag-ink">side-projects</span>${scribbleSvg("sparkle")}</a></li>
          <li><a href="#pairing-${pairing.id}"><span class="amber-tag-ink">craft</span>${scribbleSvg("sparkle")}</a></li>
        </ul>

        <div class="amber-prose ds-pairing-prose">
          <p>I never learn one new concept in isolation. I absorb it at a high level, <em>bank it</em>, and wait for a real side project that lets me reach that <strong>aha moment</strong> sooner.</p>
        </div>

        <p class="ds-pairing-footer-link">
          <a href="#pairing-${pairing.id}">Read the note <span class="amber-nudge" data-direction="north-east" aria-hidden="true">${scribbleSvg("arrow-north-east")}</span></a>
          <span class="ds-pairing-margin-note"><span class="amber-nudge" data-direction="west" aria-hidden="true">${scribbleSvg("arrow-west")}</span> start here!</span>
        </p>
      </div>
    </article>
  `;
}

function renderSpecimen(pairing: FontPairing, keepReenie: boolean): string {
  const handName = keepReenie ? "Reenie Beanie" : pairing.hand;
  return `
    <article class="ds-reading ds-pairing-specimen" style="${pairingStyle(pairing, keepReenie)}">
      <header class="ds-reading-header">
        <p class="amber-eyebrow">A permanent note · ${pairing.editorial} + ${pairing.interface} + ${handName}</p>
        <h2 class="amber-type-display ds-pairing-display">Leaning into the vibes</h2>
        <p class="ds-pairing-summary" style="margin-block:var(--amber-space-4) var(--amber-space-3)">Reflections on embracing curiosity, tinkering in the quiet hours, and making things that feel unmistakably yours.</p>
        <time class="amber-type-caption" datetime="2026-01-07">7 January 2026 · Alex Chiu · 6 min read</time>
      </header>
      <div class="amber-prose ds-pairing-prose">
        <p>Most websites start to look the same once you reach for the safe defaults. A neat geometric sans, a polite newspaper serif, and suddenly your personal notebook reads like a quarterly shareholder letter.</p>
        <p>When you pick type with a little <em>grain and eccentricity</em>, the page warms up before you even add an illustration. Long paragraphs still stay quiet and effortless to scan, yet every headline, italic aside, and <strong>moment of emphasis</strong> carries a unmistakable pulse.</p>
        <h3>Reading in the small hours</h3>
        <p>Switch the Storybook toolbar between <strong>Light</strong> (ruled notebook) and <strong>Dark</strong> (chalk on blackboard) to check how each serif’s terminals and italics hold up on both surfaces. Good reading type should feel just as inviting at 11pm as it does over morning coffee.</p>
        <blockquote><p>Go deep on anything that piques your interest — especially the odd little details nobody else bothered to notice.</p></blockquote>
        <ul>
          <li>Open counters and a generous x-height keep long essays relaxed.</li>
          <li>Distinctive true italics give quotes and asides a second voice inside the same family.</li>
          <li>Inline snippets like <code>--amber-font-editorial</code> stay cleanly separated from prose.</li>
        </ul>
      </div>
    </article>
  `;
}

export const ComparePairings: Story = {
  render: () => {
    loadPairingFonts();
    let activeId = "soft-letterpress";
    let keepReenie = false;

    const page = reviewPage(
      "03b · Font pairings",
      "Indie reading pairings",
      "Three less-mainstream, open-source pairings crafted for long-form reading alongside your current baseline. Toggle Light and Dark in the toolbar to judge how each one feels on ruled notebook paper and chalk on blackboard.",
    );

    const toolbar = markup(`
      <div class="ds-pairing-toolbar">
        <label class="ds-pairing-toggle">
          <input type="checkbox" data-keep-reenie />
          <span>Keep <strong>Reenie Beanie</strong> as the handwriting voice across all pairings</span>
        </label>
      </div>
    `);

    const gridSection = markup(
      '<section class="ds-section"><h2>Side-by-side comparison</h2><div class="ds-pairing-grid"></div></section>',
    );
    const specimenSection = markup(`
      <section class="ds-section" id="ds-pairing-specimen-section">
        <div class="ds-pairing-specimen-head">
          <h2>Full-measure reading specimen</h2>
          <div class="ds-pairing-tabs" role="tablist" aria-label="Choose pairing for reading specimen"></div>
        </div>
        <div class="ds-pairing-specimen-host"></div>
      </section>
    `);

    const grid = gridSection.querySelector<HTMLElement>(".ds-pairing-grid")!;
    const tabs = specimenSection.querySelector<HTMLElement>(".ds-pairing-tabs")!;
    const specimenHost = specimenSection.querySelector<HTMLElement>(".ds-pairing-specimen-host")!;
    const keepToggle = toolbar.querySelector<HTMLInputElement>("[data-keep-reenie]")!;

    const renderAll = () => {
      const active = pairings.find((p) => p.id === activeId) ?? pairings[0];
      grid.innerHTML = pairings.map((p) => renderCard(p, keepReenie, p.id === active.id)).join("");
      tabs.innerHTML = pairings
        .map(
          (p) =>
            `<button type="button" role="tab" aria-selected="${p.id === active.id}" class="ds-pairing-tab${p.id === active.id ? " is-active" : ""}" data-tab-pairing="${p.id}">${p.label}</button>`,
        )
        .join("");
      specimenHost.innerHTML = renderSpecimen(active, keepReenie);
    };

    keepToggle.addEventListener("change", () => {
      keepReenie = keepToggle.checked;
      renderAll();
    });

    grid.addEventListener("click", (event) => {
      const button = (event.target as Element | null)?.closest<HTMLElement>(
        "[data-select-pairing]",
      );
      if (!button) return;
      activeId = button.dataset.selectPairing!;
      renderAll();
      specimenSection.scrollIntoView({ behavior: "smooth", block: "start" });
    });

    tabs.addEventListener("click", (event) => {
      const button = (event.target as Element | null)?.closest<HTMLElement>("[data-tab-pairing]");
      if (!button) return;
      activeId = button.dataset.tabPairing!;
      renderAll();
    });

    renderAll();

    const body = content(page);
    body.append(toolbar, gridSection, specimenSection);
    return page;
  },
};
