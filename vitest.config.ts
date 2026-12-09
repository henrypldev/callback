import { defineConfig } from 'vitest/config'

// Unit tests cover pure logic (domain rules, classifiers) and run in Node,
// so they skip the Cloudflare/TanStack plugins in vite.config.ts. Component
// tests (*.test.tsx) switch to jsdom with a `@vitest-environment` comment.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test/setup.ts'],
    // The Postgres-backed suites share one test database and truncate it
    // between tests, so files must not run concurrently.
    fileParallelism: false,
  },
})
