import { defineConfig } from 'drizzle-kit'

// `bun run db:generate` (from the repository root) diffs schema.ts against
// apps/server/migrations and writes SQL. Migrations are applied by src/migrate.ts (`bun run db:migrate`, and the
// app itself on start), not drizzle-kit, so errors are shown in full.
export default defineConfig({
  dialect: 'sqlite',
  schema: './apps/server/src/store/sqlite/schema.ts',
  out: './apps/server/migrations',
  dbCredentials: { url: `file:${process.env.DATABASE_PATH ?? 'data/dev.db'}` },
})
