import { cloudflare } from '@cloudflare/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  resolve: { tsconfigPaths: true },
  environments: {
    ssr: {
      optimizeDeps: {
        include: [
          '@ui-sdk/react/agent',
          '@ui-sdk/react/alert-dialog',
          '@ui-sdk/react/button',
          '@ui-sdk/react/date-input',
          '@ui-sdk/react/dialog',
          '@ui-sdk/react/field',
          '@ui-sdk/react/input',
          '@ui-sdk/react/segmented-control',
          '@ui-sdk/react/select',
          '@ui-sdk/react/textarea',
          'drizzle-orm',
          'drizzle-orm/node-postgres',
          'drizzle-orm/pg-core',
          'effect',
          'pg',
        ],
      },
    },
  },
  plugins: [
    // Runs the SSR build inside workerd (the real Workers runtime), so
    // `vite dev` gives us real D1 bindings locally instead of a Node shim.
    cloudflare({
      viteEnvironment: { name: 'ssr' },
      // Workers AI (used by the Jev classifier) has no local emulator, so dev
      // would need a Cloudflare login. Off by default; run
      // `CF_REMOTE_BINDINGS=1 bun run dev` to try Jev against your account.
      remoteBindings: !!process.env.CF_REMOTE_BINDINGS,
    }),
    tailwindcss(),
    tanstackStart(),
    viteReact(),
  ],
})
