import { defineConfig } from 'drizzle-kit'

// `pnpm db:generate` diffs schema.ts against ./migrations and writes SQL.
// `pnpm db:migrate` applies pending migrations to DATABASE_URL (local
// Postgres in dev, the PlanetScale direct connection string for prod).
// Migrations go straight to Postgres, not through Hyperdrive.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/server/store/postgres/schema.ts',
  out: './migrations/postgres',
  dbCredentials: { url: process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/job_tracker' },
})
