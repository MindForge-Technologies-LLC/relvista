import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // App UI must compose the shared primitives. Native file inputs are kept
  // for upload behavior; custom rating/card-title buttons have local exceptions.
  {
    files: ["app/**/*.tsx", "components/**/*.tsx"],
    ignores: ["components/_ui/**"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "JSXOpeningElement[name.name='select']",
          message:
            "Use Select for form fields or FilterMenu for list/board filters.",
        },
        {
          selector: "JSXOpeningElement[name.name='textarea']",
          message: "Use Textarea from components/_ui/control.",
        },
        {
          selector:
            "JSXOpeningElement[name.name=/^(table|thead|tbody|tr|th|td)$/]",
          message: "Use the shared Table primitives used by Companies.",
        },
        {
          selector:
            "JSXOpeningElement[name.name='input']:not(:has(JSXAttribute[name.name='type'][value.value='file']))",
          message: "Use Input or Checkbox from components/_ui.",
        },
        {
          selector: "JSXOpeningElement[name.name='button']",
          message:
            "Use Button; specialized composite controls must explain any exception locally.",
        },
      ],
    },
  },
  globalIgnores([
    "node_modules/**",
    ".next/**",
    "out/**",
    "build/**",
    // Cloudflare build output: bundled third-party code, not ours to lint.
    ".open-next/**",
    ".wrangler/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
