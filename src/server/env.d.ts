import type { JevRequest } from './classifier/jev'

declare global {
  // Optional config that `wrangler types` can't see because it's a secret or
  // may be absent. Merged into the generated `Cloudflare.Env`.
  namespace Cloudflare {
    interface Env {
      /** Direct Postgres URL. Used when there's no HYPERDRIVE binding. */
      DATABASE_URL?: string
    }
  }

  // Teach the Workers AI binding's types about Jev, so `env.AI.run('typesafe/jev', …)`
  // type-checks its input. The output stays `unknown` and is decoded with a Schema.
  interface AiModels {
    'typesafe/jev': { inputs: JevRequest; postProcessedOutputs: unknown }
  }
}
