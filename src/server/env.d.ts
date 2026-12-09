import type { JevRequest } from './classifier/jev'

declare global {
  // Optional config that `wrangler types` can't see because it's a secret or
  // may be absent. Merged into the generated `Cloudflare.Env`.
  namespace Cloudflare {
    interface Env {
      /** Direct Postgres URL. Used when there's no HYPERDRIVE binding. */
      DATABASE_URL?: string
      /** Clerk sign-in (README → "Sign-in"). Both set = Clerk is the sign-in provider. */
      CLERK_SECRET_KEY?: string
      CLERK_PUBLISHABLE_KEY?: string
      /** OAuth client from Google Cloud Console (README → "Google sign-in and the optional Gmail API sync"). */
      GOOGLE_CLIENT_ID?: string
      GOOGLE_CLIENT_SECRET?: string
      /** 32 random bytes, base64. Encrypts Gmail refresh tokens at rest. `openssl rand -base64 32` */
      TOKEN_ENCRYPTION_KEY?: string
    }
  }

  // Teach the Workers AI binding's types about Jev, so `env.AI.run('typesafe/jev', …)`
  // type-checks its input. The output stays `unknown` and is decoded with a Schema.
  interface AiModels {
    'typesafe/jev': { inputs: JevRequest; postProcessedOutputs: unknown }
  }
}
