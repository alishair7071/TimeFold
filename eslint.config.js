// @ts-check
import comments from "@eslint-community/eslint-plugin-eslint-comments/configs";
import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "core/bundle/**",
      "shell/release/**",
      "capture/**",
      "contracts/py/**",
      "**/*.js",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  comments.recommended,
  {
    languageOptions: {
      parserOptions: {
        // Files outside any tsconfig.json; tsc still checks the ui ones via
        // ui/tsconfig.node.json, this only lets ESLint parse them.
        projectService: {
          allowDefaultProject: ["vitest.config.ts", "ui/vite.config.ts", "ui/dev/*.ts"],
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // stdout is a protocol in core and capture; logging goes through loggers.
      "no-console": "error",
      // Every eslint-disable must say why.
      "@eslint-community/eslint-comments/require-description": "error",
      "@typescript-eslint/no-non-null-assertion": "error",
      // `() => window.hide()` is clearer than `() => { window.hide(); }`.
      "@typescript-eslint/no-confusing-void-expression": ["error", { ignoreArrowShorthand: true }],
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: false }],
    },
  },
  {
    files: ["ui/src/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
);
