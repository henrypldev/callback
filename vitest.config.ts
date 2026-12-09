import { defineConfig } from 'vitest/config'

// Unit tests cover pure logic (domain rules, classifiers) and run in Node,
// so they skip the Cloudflare/TanStack plugins in vite.config.ts.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: { include: ['src/**/*.test.ts'] },
})
