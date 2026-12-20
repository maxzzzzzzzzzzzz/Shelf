// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', 'desktop/dist*/'],
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      // React Native assets and optional native modules must be loaded with
      // require(): Metro resolves them at build time.
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
]);
