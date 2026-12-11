import type { Meta, StoryObj } from "../../../.storybook/types";
import { colourTokens } from "../catalog";
import { scribbleSvg } from "../scribbles";
import { contrastRatio } from "../token-values";
import { colourSwatch, content, markup, reviewPage, modeTokens, storyColorMode } from "./review";

const meta = {
  title: "Foundations/Colour",
  parameters: { renderer: "html", controls: { disable: true } },
} satisfies Meta;

export default meta;
type Story = StoryObj;

export const SemanticTokens: Story = {
  render: (_, { globals }) => {
    const mode = storyColorMode(globals);
    const page = reviewPage(
      "02 · Colour",
      "Colour tokens",
      `Choose a colour by its job, not its hex value. Reviewing ${mode} mode: these swatches and the Storybook interface resolve their values directly from tokens.css. Switch Light, Dark, or System in the toolbar.`,
    );
    for (const group of ["Surfaces", "Text & accents", "Details", "Code"]) {
      const section = markup(
        `<section class="ds-section"><h2>${group}</h2><div class="ds-colour-grid"></div></section>`,
      );
      const grid = section.querySelector(".ds-colour-grid")!;
      for (const item of colourTokens.filter((token) => token.group === group)) {
        grid.append(colourSwatch(item.name, item.token, item.use, mode));
      }
      content(page).append(section);
    }
    content(page).append(
      markup(
        '<p class="ds-footnote">Use semantic tokens in components. Palette tokens are implementation details. Both modes keep normal text at AA on all three surfaces: ruled paper and deep-green ink by day; seasoned slate blackboard, white chalk, and yellow chalk after dark.</p>',
      ),
    );
    return page;
  },
};

export const Contrast: Story = {
  render: (_, { globals }) => {
    const mode = storyColorMode(globals);
    const tokens = modeTokens(mode);
    const page = reviewPage(
      "02 · Colour",
      "Contrast, checked",
      `Actual WCAG 2 contrast ratios for ${mode} mode, calculated from the current CSS. Normal text needs at least 4.5:1. Switch modes in the toolbar to compare. Fine decorative rules are not interactive boundaries.`,
    );
    const table = markup(`
      <section class="ds-section">
        <h2>Normal-size text on paper and code surfaces</h2>
        <div class="ds-table-wrap" role="region" aria-label="Colour contrast ratios" tabindex="0">
          <table class="ds-table"><thead><tr><th scope="col">Foreground</th><th scope="col">Background</th><th scope="col">Sample</th><th scope="col">Ratio / normal text</th></tr></thead><tbody></tbody></table>
        </div>
      </section>
    `);
    const rows = table.querySelector("tbody")!;
    for (const foreground of ["text", "text-muted", "accent"]) {
      for (const background of ["page", "surface", "surface-muted"]) {
        const frontToken = `--amber-color-${foreground}`;
        const backToken = `--amber-color-${background}`;
        const ratio = contrastRatio(tokens.value(frontToken), tokens.value(backToken));
        const row = document.createElement("tr");
        row.innerHTML = `<td>${foreground}</td><td>${background}</td><td><span class="ds-contrast-sample">Aa 0123</span></td><td>${ratio.toFixed(2)}:1 · ${ratio >= 4.5 ? "AA pass" : "Below AA"}</td>`;
        const sample = row.querySelector<HTMLElement>(".ds-contrast-sample")!;
        sample.style.color = `var(${frontToken})`;
        sample.style.backgroundColor = `var(${backToken})`;
        rows.append(row);
      }
    }
    for (const foreground of ["code-text", "code-comment"]) {
      const frontToken = `--amber-color-${foreground}`;
      const ratio = contrastRatio(
        tokens.value(frontToken),
        tokens.value("--amber-color-code-background"),
      );
      const row = document.createElement("tr");
      row.innerHTML = `<td>${foreground}</td><td>code-background</td><td><span class="ds-contrast-sample">// a small experiment</span></td><td>${ratio.toFixed(2)}:1 · ${ratio >= 4.5 ? "AA pass" : "Below AA"}</td>`;
      const sample = row.querySelector<HTMLElement>(".ds-contrast-sample")!;
      sample.style.color = `var(${frontToken})`;
      sample.style.backgroundColor = "var(--amber-color-code-background)";
      rows.append(row);
    }
    content(page).append(table);
    const selection = contrastRatio(
      tokens.value("--amber-color-selection-text"),
      tokens.value("--amber-color-selection"),
    );
    const focus = contrastRatio(
      tokens.value("--amber-color-focus"),
      tokens.value("--amber-color-page"),
    );
    content(page).append(
      markup(
        `<p class="ds-footnote">Selection text: ${selection.toFixed(2)}:1. Focus ring against paper: ${focus.toFixed(2)}:1 (minimum 3:1). Token tests protect these pairings when the palette changes.</p>`,
      ),
    );
    return page;
  },
};

export const LightAndDark: Story = {
  render: () => {
    const page = reviewPage(
      "02 · Colour",
      "Notebook by day, blackboard by night",
      "Two distinct tactile surfaces sharing one voice, one type scale, and the exact same motions and doodles. Hover the title, tags, or arrow on either side to compare ink on ruled paper against chalk on slate.",
    );
    const comparison = markup(
      '<section class="ds-section ds-mode-comparison" aria-label="Light and dark comparison"></section>',
    );
    const modes = [
      {
        mode: "light",
        label: "Light · ruled notebook",
        summary: "Warm ruled paper, ballpoint ink, and ochre marker swipes.",
      },
      {
        mode: "dark",
        label: "Dark · chalk on blackboard",
        summary: "Dusted slate, powdery white chalk, and yellow chalk highlights.",
      },
    ] as const;
    for (const { mode, label, summary } of modes) {
      const specimen = markup(`
        <article class="amber-theme ds-mode" data-theme="amber" data-color-mode="${mode}">
          <h2 class="amber-eyebrow">${label}</h2>
          <p class="ds-mode-meta amber-type-caption">Learning & making · 7 Jan 2026</p>
          <h3 class="amber-type-title"><a href="#light-dark-${mode}" style="text-decoration:none"><span class="amber-route">Skill-stacking</span></a></h3>
          <p class="ds-mode-summary amber-type-summary">${summary}</p>
          <ul class="amber-note-tags" aria-label="${label} topics" style="margin-block-end:var(--amber-space-4)">
            <li><a href="#light-dark-${mode}"><span class="amber-tag-ink">notebook</span>${scribbleSvg("sparkle")}</a></li>
            <li><a href="#light-dark-${mode}"><span class="amber-tag-ink">playful</span>${scribbleSvg("sparkle")}</a></li>
          </ul>
          <p style="display:flex;flex-wrap:wrap;align-items:center;gap:var(--amber-space-4);margin-block-end:var(--amber-space-5)">
            <span class="amber-badge amber-badge--draft">Draft</span>
            <span class="amber-badge amber-badge--meta">Updated</span>
          </p>
          <p class="amber-type-reading">A quieter space for ideas, whether you’re reading over morning coffee or in the small hours.</p>
          <a href="#light-dark-${mode}" style="gap:var(--amber-space-2);text-decoration:none">Read the note <span class="amber-nudge" data-direction="north-east" aria-hidden="true">${scribbleSvg("arrow-north-east")}</span></a>
        </article>
      `);
      comparison.querySelector(".ds-mode-comparison")!.append(specimen);
    }
    content(page).append(comparison);
    return page;
  },
};
