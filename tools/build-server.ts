/* oxlint-disable no-console -- a build script; its output is the point. */

// Compiles the server into one executable for this computer:
//
//   bun tools/build-server.ts dist/callback-server
//
// Run `bun run build` first: the executable carries the web app's server
// half (apps/web/dist/server), while its static files (apps/web/dist/client)
// stay a folder the executable serves. Two things need help to fit in one
// file, and the plugin below gives it:
// - libsql picks its native module by platform at run time
//   (require(`@libsql/${target}`)), which a bundler can't follow. Naming this
//   computer's module outright lets Bun embed it.
// - drizzle's migrator reads a folder, so the migrations go in as a module
//   (callback:migrations) that bin.ts writes back out.

import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

import type { BunPlugin } from 'bun'

const root = join(import.meta.dir, '..')
const outfile = process.argv[2] ?? join(root, 'dist/callback-server')
const migrations = join(root, 'apps/server/migrations')
const webServer = join(root, 'apps/web/dist/server/server.js')

// The names @libsql publishes its native modules under. Linux builds use
// glibc, as libsql itself does under Bun.
const libsqlTarget = process.platform === 'linux' ? `linux-${process.arch}-gnu` : `${process.platform}-${process.arch}`

const callback: BunPlugin = {
  name: 'callback-server',
  setup(build) {
    build.onLoad({ filter: /[\\/]node_modules[\\/]libsql[\\/]index\.js$/ }, ({ path }) => {
      const source = readFileSync(path, 'utf8')
      const dynamic = 'return require(`@libsql/${target}`);'
      if (!source.includes(dynamic)) {
        throw new Error(`libsql no longer loads its native module with ${dynamic}; update tools/build-server.ts.`)
      }
      return { contents: source.replace(dynamic, `return require("@libsql/${libsqlTarget}");`), loader: 'js' }
    })
    build.onResolve({ filter: /^callback:web-server$/ }, () => ({ path: webServer }))
    build.onResolve({ filter: /^callback:migrations$/ }, () => ({ path: migrations, namespace: 'migrations' }))
    build.onLoad({ filter: /.*/, namespace: 'migrations' }, () => {
      const files = Object.fromEntries(
        readdirSync(migrations, { recursive: true, withFileTypes: true })
          .filter((entry) => entry.isFile())
          .map((entry) => {
            const path = join(entry.parentPath, entry.name)
            return [relative(migrations, path), readFileSync(path, 'utf8')]
          }),
      )
      return { contents: `export default ${JSON.stringify(files)}`, loader: 'js' }
    })
  },
}

const result = await Bun.build({
  entrypoints: [join(root, 'apps/server/src/bin.ts')],
  compile: { outfile },
  target: 'bun',
  minify: true,
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [callback],
})
if (!result.success) {
  for (const log of result.logs) {
    console.error(log)
  }
  process.exit(1)
}
console.log(`Built ${outfile}`)
