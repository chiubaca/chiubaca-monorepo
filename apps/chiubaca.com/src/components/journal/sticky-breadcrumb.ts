export function registerStickyBreadcrumb() {
  if (typeof window === "undefined" || customElements.get("amber-sticky-breadcrumb")) return;

  // Reveals a discreet top breadcrumb bar only once the page's primary header
  // navigation has scrolled above the viewport. Stays hidden and inert without JS.
  class AmberStickyBreadcrumb extends HTMLElement {
    private observer?: IntersectionObserver;

    connectedCallback() {
      const page = this.closest(".amber-page") ?? document;
      const header = page.querySelector<HTMLElement>(".amber-header");
      if (!header) return;

      this.setVisible(false);

      if (typeof IntersectionObserver === "undefined") return;

      this.observer = new IntersectionObserver(
        (entries) => {
          const entry = entries[entries.length - 1];
          if (!entry) return;
          const scrolledPast = !entry.isIntersecting && entry.boundingClientRect.bottom <= 0;
          this.setVisible(scrolledPast);
        },
        { threshold: 0 },
      );

      this.observer.observe(header);
    }

    disconnectedCallback() {
      this.observer?.disconnect();
      this.observer = undefined;
    }

    private setVisible(visible: boolean) {
      if (visible) {
        this.dataset.visible = "true";
        this.removeAttribute("inert");
        this.removeAttribute("aria-hidden");
      } else {
        delete this.dataset.visible;
        this.setAttribute("inert", "");
        this.setAttribute("aria-hidden", "true");
      }
    }
  }

  customElements.define("amber-sticky-breadcrumb", AmberStickyBreadcrumb);
}

registerStickyBreadcrumb();
