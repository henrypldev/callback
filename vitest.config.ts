import { defineConfig } from 'vitest/config'

// Unit tests cover pure logic (domain rules, classifiers) and run in Node,
// so they skip the Cloudflare/TanStack plugins in vite.config.ts. Component
// tests (*.test.tsx) switch to jsdom with a `@vitest-environment` comment.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    include: ['{apps,packages}/*/src/**/*.test.{ts,tsx}'],
    setupFiles: ['./apps/web/src/test/setup.ts', './apps/server/src/test/setup.ts'],
  },
})
