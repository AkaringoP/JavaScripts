let customConfig = [];
let hasIgnoresFile = false;
try {
  require.resolve('./eslint.ignores.cjs');
  hasIgnoresFile = true;
} catch {
  // eslint.ignores.cjs doesn't exist
}

if (hasIgnoresFile) {
  const ignores = require('./eslint.ignores.cjs');
  customConfig = [{ignores}];
}

// The scripts run in Node: its globals are theirs.
const nodeScripts = {
  files: ['scripts/**/*.mjs'],
  languageOptions: {
    globals: {console: 'readonly', process: 'readonly'},
  },
};

module.exports = [...customConfig, ...require('gts'), nodeScripts];
