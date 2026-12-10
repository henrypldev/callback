import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// `vite dev` serves the app with hot reload; `vite build` writes
// apps/web/dist/client (static assets) and dist/server/server.js (a fetch
// handler), which apps/server/src/main.ts serves in production. Run from the
// repository root (`bun run dev`, `bun run build`), so .env and data/ are
// found there; `root` points Vite at this folder.
export default defineConfig({
  root: import.meta.dirname,
  resolve: { tsconfigPaths: true },
  server: { port: 5173 },
  plugins: [tailwindcss(), tanstackStart(), viteReact()],
})
