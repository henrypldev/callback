import { defineConfig } from 'drizzle-kit'

// `bun run db:generate` diffs schema.ts against ./migrations and writes SQL.
// `bun run db:migrate` applies pending migrations to DATABASE_URL (the dev
// Postgres). In Docker the app applies them itself on start (server/main.ts).
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/server/store/postgres/schema.ts',
  out: './migrations/postgres',
  dbCredentials: { url: process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/job_tracker' },
})
