// Optional config that `wrangler types` can't see because it's a secret or
// may be absent. Merged into the generated `Cloudflare.Env`.
declare namespace Cloudflare {
  interface Env {
    /** Direct Postgres URL. Used when there's no HYPERDRIVE binding. */
    DATABASE_URL?: string
  }
}
