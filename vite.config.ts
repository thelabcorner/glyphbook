import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { viteSingleFile } from "vite-plugin-singlefile";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// https://vite.dev/config/
export default defineConfig({
  // Relative URLs: the site is served from a sub-path on GitHub Pages, and the service worker must resolve beside index.html.
  base: "./",
  // Stamp the precached single-file shell with the Actions commit so shell-only changes reach existing installs.
  define: {
    __GLYPHBOOK_BUILD_ID__: JSON.stringify(process.env.GITHUB_SHA ?? Date.now().toString()),
  },
  plugins: [
    react(),
    tailwindcss(),
    viteSingleFile(),
    // Only the shell is precached; the page registers sw.js itself (see main.tsx). Dev never registers a worker.
    VitePWA({
      strategies: "injectManifest",
      srcDir: "src",
      filename: "sw.ts",
      injectRegister: false,
      manifest: false,
      injectManifest: {
        globPatterns: ["index.html"],
        // The single-file shell is about 4.3 MB; the offline copy of the app is the point of precaching it.
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
      },
    }),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
});
