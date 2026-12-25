import js from "@eslint/js";
import ts from "typescript-eslint";
import hooks from "eslint-plugin-react-hooks";
export default [
  { ignores: ["public/ocr/**", "dist/**", ".wrangler/**"] },
  js.configs.recommended,
  ...ts.configs.recommended,
  {
    files: ["**/*.{tsx,ts}"],
    plugins: { "react-hooks": hooks },
    rules: {
      ...hooks.configs.flat.recommended.rules,
      "no-console": "error",
      "@typescript-eslint/no-explicit-any": "error",
    },
  },
];
