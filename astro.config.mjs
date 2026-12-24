import { defineConfig } from "astro/config";
import tailwind from "@astrojs/tailwind";
import svelte from "@astrojs/svelte";

import icon from "astro-icon";
import remarkCodeSlips from "./src/plugins/remark-code-slips.mjs";
import rehypeArtSections from "./src/plugins/rehype-art-sections.mjs";
import rehypeCaptions from "./src/plugins/rehype-captions.mjs";
import slimBuild from "./src/plugins/slim-build.mjs";

// https://astro.build/config
export default defineConfig({
  site: "https://k0stur.dev",
  // The tools moved into the workshop: their old links still work
  redirects: {
    "/tools": "/workshop",
    "/tools/draw-out": "/workshop/draw-out",
    "/tools/colour-wheel": "/workshop/colour-wheel",
    "/tools/palette": "/workshop/palette",
  },
  // Its invisible hover area sat over the avatar maker's controls at the bottom of the screen
  devToolbar: { enabled: false },
  integrations: [tailwind(), svelte(), icon(), slimBuild()],
  image: {
    // Stock sharp, plus an on-disk cache so the dev server encodes each image only once
    service: { entrypoint: "./src/services/cached-sharp.ts" },
  },
  markdown: {
    // Code colours in dev log posts: a muted dark theme that sits on the dark code slips
    shikiConfig: { theme: "vitesse-dark" },
    // Each code block becomes a "slip" labelled with its language (see the plugin)
    remarkPlugins: [remarkCodeSlips],
    // Lines that are only italic/bold become captions; on standalone pages, a section with
    // a line of images in it gets the images beside its text (see the plugins)
    rehypePlugins: [rehypeCaptions, rehypeArtSections],
  },
  prefetch: {
    defaultStrategy: "viewport",
  },
  build: {
    format: "file"
  },
  vite: {
    // A build empties this cache: with its own, it can't break a dev server that's running
    cacheDir: process.argv.includes("build") ? "node_modules/.vite-build" : "node_modules/.vite",
    // sharp is a native, server-only module (src/helpers/art-panel.ts): never try to bundle it
    optimizeDeps: { exclude: ["sharp"] },
    ssr: { external: ["sharp"] },
  },
});