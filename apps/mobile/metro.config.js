// Metro for a Bun workspace with hoisted node_modules (bunfig.toml).
// Expo's default config already watches the workspace root and resolves
// from both node_modules folders (https://docs.expo.dev/guides/monorepos/),
// so @job-tracker/contracts and @job-tracker/domain resolve as source files
// through their `exports` maps. Nothing to add; the file stays so the setup
// is explicit and there is one place to extend it.
const { getDefaultConfig } = require('expo/metro-config')

module.exports = getDefaultConfig(__dirname)
