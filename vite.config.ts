import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// `vite dev` serves the app with hot reload; `vite build` writes
// dist/client (static assets) and dist/server/server.js (a fetch handler),
// which server/main.ts serves in production.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  server: { port: 5173 },
  plugins: [tailwindcss(), tanstackStart(), viteReact()],
})
