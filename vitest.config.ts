import { defineConfig } from "vitest/config";

// One root config with a project per tested package, so `pnpm test` runs
// everything with a single vitest install. UI and shell have no tests in phase 1.
export default defineConfig({
  test: {
    projects: [
      { test: { name: "contracts", root: "./contracts", include: ["test/**/*.test.ts"] } },
      { test: { name: "storage", root: "./storage", include: ["test/**/*.test.ts"] } },
      { test: { name: "core", root: "./core", include: ["test/**/*.test.ts"] } },
    ],
  },
});
