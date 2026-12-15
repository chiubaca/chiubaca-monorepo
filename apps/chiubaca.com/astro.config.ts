import cloudflare from "@astrojs/cloudflare";
import alpinejs from "@astrojs/alpinejs";
import preact from "@astrojs/preact";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";
import { createMarkdownOptions } from "./src/lib/markdown-config";

export default defineConfig({
  integrations: [alpinejs(), preact()],

  vite: {
    plugins: [...tailwindcss()] as any,
    server: {
      allowedHosts: [".ts.net"],
    },
  },

  markdown: createMarkdownOptions(),

  site: "https://chiubaca.com",

  adapter: cloudflare(),
});
