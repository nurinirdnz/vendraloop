import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/**
 * Node 25+ turns on its own experimental `localStorage` and prints a warning in
 * every test worker. Tests use jsdom's storage instead, so switch Node's off.
 * The flag only exists from Node 22, so older Node versions get no flag.
 */
const NODE_MAJOR_VERSION = Number(process.versions.node.split(".")[0]);
const TEST_WORKER_NODE_FLAGS = NODE_MAJOR_VERSION >= 22 ? ["--no-experimental-webstorage"] : [];

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: "./src/test/setup.ts",
    poolOptions: {
      forks: { execArgv: TEST_WORKER_NODE_FLAGS },
    },
  },
});
