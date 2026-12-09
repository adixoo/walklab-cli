// Builds the dashboard into web/dist, which the walklab server serves. No dev server: run `npm run build`.
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  base: "/",
  plugins: [tailwindcss()],
  // @video: the video's own components (remotion/), for the live preview.
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)), "@video": fileURLToPath(new URL("../remotion", import.meta.url)) } },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    assetsDir: "assets",
    chunkSizeWarningLimit: 1000, // served from this computer, so one larger file loads instantly
    // Radix and lucide mark modules "use client" for server components; this app only runs in the browser.
    rolldownOptions: { onwarn: (warning, warn) => warning.code !== "MODULE_LEVEL_DIRECTIVE" && warn(warning) },
  },
});
