import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  build: {
    modulePreload: false,
    rolldownOptions: {
      input: {
        newtab: fileURLToPath(new URL("./newtab.html", import.meta.url)),
        popup: fileURLToPath(new URL("./popup.html", import.meta.url)),
        "service-worker": fileURLToPath(
          new URL("./src/chrome/service-worker.ts", import.meta.url),
        ),
      },
      output: {
        entryFileNames: (chunk) =>
          chunk.name === "service-worker"
            ? "service-worker.js"
            : "assets/[name]-[hash].js",
      },
    },
  },
});
