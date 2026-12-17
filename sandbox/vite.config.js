import { resolve } from "node:path";
import { defineConfig } from "vite";

// multi-page build so the agent can navigate between real pages
export default defineConfig({
  root: __dirname,
  build: {
    rollupOptions: {
      input: {
        index: resolve(__dirname, "index.html"),
        personnel: resolve(__dirname, "personnel.html"),
        reports: resolve(__dirname, "reports.html"),
        queue: resolve(__dirname, "queue.html"),
        chat: resolve(__dirname, "chat.html"),
        inject: resolve(__dirname, "inject.html"),
      },
    },
  },
});
