import js from "@eslint/js"
import tseslint from "typescript-eslint"
import reactHooks from "eslint-plugin-react-hooks"
import globals from "globals"

export default tseslint.config(
  { ignores: ["**/dist/**", "**/.wrangler/**", "**/node_modules/**", "**/coverage/**", "**/*.d.ts", "**/dev-dist/**", ".claude/**", "**/target/**", "**/src-tauri/gen/**", "apps/mobile/ios/**", "apps/mobile/android/**", "apps/mobile/.expo/**", "**/native-editor-dist/**", "apps/mobile/src/editor/generated/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.browser, ...globals.node, ...globals.serviceworker } },
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      "@typescript-eslint/consistent-type-imports": "error",
    },
  },
  {
    // packages/client must run on a phone too: browser globals only inside the browser adapter,
    // and no React or React DOM at all (docs/architecture.md).
    files: ["packages/client/src/**/*.ts"],
    ignores: ["packages/client/src/browser.ts", "packages/client/src/browser.test.ts"],
    rules: {
      "no-restricted-globals": [
        "error",
        ...["window", "document", "navigator", "localStorage", "sessionStorage", "location", "self", "Notification"].map((name) => ({
          name,
          message: "Browser-only global. Take it as an adapter (src/platform.ts) or put it in src/browser.ts.",
        })),
      ],
      "no-restricted-imports": ["error", { patterns: ["react", "react-dom", "react-dom/*", "react/*"] }],
    },
  },
  {
    files: ["apps/app/**/*.{ts,tsx}", "apps/mobile/**/*.{ts,tsx}", "packages/ui/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    rules: { "react-hooks/rules-of-hooks": "error", "react-hooks/exhaustive-deps": "error" },
  },
)
