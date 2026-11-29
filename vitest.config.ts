import { defineConfig } from "vitest/config";

// One root config with a project per tested package, so `pnpm test` runs
// everything with a single vitest install. The ui project covers its pure
// functions only; nothing renders there. shell has no tests.
export default defineConfig({
  test: {
    projects: [
      { test: { name: "contracts", root: "./contracts", include: ["test/**/*.test.ts"] } },
      { test: { name: "storage", root: "./storage", include: ["test/**/*.test.ts"] } },
      { test: { name: "ui", root: "./ui", include: ["test/**/*.test.ts"] } },
      { test: { name: "core", root: "./core", include: ["test/**/*.test.ts"] } },
    ],
  },
});
