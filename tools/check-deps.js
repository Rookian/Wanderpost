// Exits with 1 when a dependency in package.json is not installed (node_modules is older
// than the code, after an update). Used by Start.bat and by the self-update in server.js.
'use strict';
const path = require('path');
const root = path.join(__dirname, '..');
const { dependencies = {} } = require(path.join(root, 'package.json'));
const missing = Object.keys(dependencies).filter(name => {
  try { require.resolve(name, { paths: [root] }); return false; } catch { return true; }
});
if (missing.length) {
  console.log(`Missing: ${missing.join(', ')}`);
  process.exit(1);
}
