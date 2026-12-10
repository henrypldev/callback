import { Layer } from 'effect'

import { classifierConfig } from '../config'
import { HeuristicClassifierLayer } from './heuristic'
import { JevClassifierLayer, typesafeApi } from './jev'

export * from './EmailClassifier'

/**
 * Picks the classifier from config (see classifierConfig): Jev over
 * TypeSafe's API when TYPESAFE_API_KEY is set, otherwise the offline
 * keyword heuristic.
 */
export const ClassifierLive = Layer.suspend(() => {
  const config = classifierConfig()
  return config.kind === 'jev' ? JevClassifierLayer(typesafeApi(config)) : HeuristicClassifierLayer
})
