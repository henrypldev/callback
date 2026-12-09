import { env } from 'cloudflare:workers'
import { Layer } from 'effect'

import { HeuristicClassifierLayer } from './heuristic'
import { JevClassifierLayer } from './jev'

export * from './EmailClassifier'

/**
 * Picks the classifier from config: set the `CLASSIFIER` var to "jev" (and
 * keep the `AI` binding in wrangler.jsonc) to use Jev. Defaults to the
 * heuristic so local dev and self-hosting work with no Cloudflare account.
 */
export const ClassifierLive = Layer.suspend(() =>
  env.CLASSIFIER === 'jev'
    ? JevClassifierLayer({ run: (model, input) => env.AI.run(model, input) })
    : HeuristicClassifierLayer,
)
