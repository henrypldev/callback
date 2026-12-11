import cloudflare from '@cloudflare/oxlint-config'
import { defineConfig } from 'oxlint'

// Cloudflare's shared preset (built on @nkzw/oxlint-config): strict type
// safety, promise handling, type-only imports. Type-aware rules run on tsrs.
export default defineConfig({
  extends: [cloudflare],
  env: cloudflare.env,
  ignorePatterns: [
    ...cloudflare.ignorePatterns,
    '**/routeTree.gen.ts',
    '**/migrations/**',
    '**/dist/**',
    '**/.expo/**',
    '**/metro.config.js',
    'prototypes/**',
  ],
})
