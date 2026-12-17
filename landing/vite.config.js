import { resolve } from "node:path";
import { defineConfig } from "vite";

// two pages: the landing page and the full dashboard
export default defineConfig({
  root: __dirname,
  // the demo imports the real privacy engine from the extension source
  server: { fs: { allow: [resolve(__dirname, "..")] } },
  build: {
    rollupOptions: {
      input: {
        index: resolve(__dirname, "index.html"),
        dashboard: resolve(__dirname, "dashboard.html"),
        demo: resolve(__dirname, "demo.html"),
        playground: resolve(__dirname, "playground.html"),
      },
    },
  },
});
