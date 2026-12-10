import { Layer } from 'effect'

import { classifierConfig } from '../config'
import { HeuristicClassifierLayer } from './heuristic'
import { JevClassifierLayer, workersAiRest } from './jev'

export * from './EmailClassifier'

/**
 * Picks the classifier from config (see classifierConfig): Jev over
 * Cloudflare's Workers AI REST API when credentials are set, otherwise the
 * offline keyword heuristic.
 */
export const ClassifierLive = Layer.suspend(() => {
  const config = classifierConfig()
  return config.kind === 'jev' ? JevClassifierLayer(workersAiRest(config)) : HeuristicClassifierLayer
})
