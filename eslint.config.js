// ESLint: the recommended rules for the server, the tools, the tests and the page.
// The page's scripts are classic scripts sharing one global scope (ADR-0002), so names
// defined in one file and used in another are not reported there (no-undef is off and
// unused top-level functions are allowed).
const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  { ignores: ['node_modules/', 'playwright-report/', 'test-results/', 'docs/map/', 'design/', 'maps/', 'whatsapp-profile/'] },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'commonjs', globals: { ...globals.node } },
    rules: {
      'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }],
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
  {
    files: ['public/**/*.js'],
    languageOptions: { sourceType: 'script', globals: { ...globals.browser, module: 'readonly' } },
    rules: {
      'no-undef': 'off',
      'no-unused-vars': ['error', { vars: 'local', args: 'none', caughtErrors: 'none', ignoreRestSiblings: true }],
    },
  },
  {
    // code inside page.evaluate() runs in the browser
    files: ['publisher.js', 'test/ui/**/*.js'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
  },
  {
    // Playwright fixtures must destructure their (empty) dependencies
    files: ['test/ui/fixtures.js'],
    rules: { 'no-empty-pattern': 'off' },
  },
];
