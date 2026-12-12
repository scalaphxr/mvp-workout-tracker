// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require("eslint-config-expo/flat");

// Use hex escapes for slashes so the pattern also works in ESLint AST selectors.
const vectorIcons = String.raw`^@expo\x2fvector-icons(?:\x2f|$)`;
const iconMessage = 'Use the shared AppIcon from @/components/app-icon.';

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ["dist/*"],
  },
  {
    files: ['src/**/*.{js,jsx,ts,tsx,mjs,cjs,mts,cts}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{ regex: vectorIcons, message: iconMessage }],
      }],
      'no-restricted-syntax': ['error', ...[
        'ImportExpression[source',
        'CallExpression[callee.name="require"][arguments.0',
        'TSExternalModuleReference[expression',
      ].map((prefix) => ({
        selector: `${prefix}.value=/${vectorIcons}/]`,
        message: iconMessage,
      }))],
    },
  },
]);
