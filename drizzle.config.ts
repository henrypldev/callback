import { defineConfig } from 'drizzle-kit'

// `bun run db:generate` diffs schema.ts against ./migrations and writes SQL.
// Migrations are applied by server/migrate.ts (`bun run db:migrate`, and the
// app itself on start), not drizzle-kit, so errors are shown in full.
export default defineConfig({
  dialect: 'sqlite',
  schema: './src/server/store/sqlite/schema.ts',
  out: './migrations',
  dbCredentials: { url: `file:${process.env.DATABASE_PATH ?? 'data/dev.db'}` },
})
