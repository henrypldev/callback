import { defineConfig } from 'drizzle-kit'

// `bun run db:generate` diffs schema.ts against ./migrations and writes SQL.
// Migrations are applied by server/migrate.ts (`bun run db:migrate`, and the
// app itself on start), not drizzle-kit, so errors are shown in full.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/server/store/postgres/schema.ts',
  out: './migrations/postgres',
  dbCredentials: { url: process.env.DATABASE_URL ?? 'postgres://postgres:postgres@127.0.0.1:5433/job_tracker' },
})
