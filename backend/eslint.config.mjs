import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

/**
 * The backend had no linter: `pnpm lint` ran `tsc --noEmit`, which is a type check wearing a
 * lint script's name. The type check is still `pnpm typecheck`; this file is the lint.
 *
 * The security rules live in Semgrep, in `.github/workflows/security.yml`, which understands
 * data flow in a way a linter cannot.
 */
const eslintConfig = defineConfig([
  globalIgnores(["generated/**", "coverage/**", "node_modules/**", "*.tsbuildinfo"]),
  ...tseslint.configs.recommended,
  {
    files: ["**/*.ts"],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      // Warnings, not errors: the codebase carries a backlog of these from before there was a
      // linter. They are now visible on every run, so the backlog can be worked down instead of
      // growing, without blocking every pull request on the day the linter arrives.
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/no-non-null-assertion": "warn",
    },
  },
  {
    // Tests build fixtures with partial shapes on purpose.
    files: ["**/*.test.ts", "tests/**/*.ts"],
    rules: { "@typescript-eslint/no-non-null-assertion": "off" },
  },
]);

export default eslintConfig;
