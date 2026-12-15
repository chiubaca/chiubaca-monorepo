import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "chiubaca-com",
    compatibilityDate: "2026-05-06",
    compatibilityFlags: ["nodejs_compat"],
    domains: ["chiubaca.com"],
    env: {
      BROWSER: bindings.browser({}),
    },
  },
});
