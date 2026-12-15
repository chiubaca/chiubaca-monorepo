interface Window {
  Alpine: import("alpinejs").Alpine;
}

/// <reference types="astro/client" />

interface ImportMetaEnv {
  readonly PUBLIC_LIVE_VIEWERS_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
