import { Effect } from 'effect'

import { appPassword } from '../config'
import { Store } from '../store/Store'

/** The owner's row. Email is only a stable key; nothing is sent to it. */
const OWNER = { email: 'owner@localhost', name: null }

export const ensureOwner = Effect.flatMap(Store, (store) => store.upsertUser(OWNER))

/** True when APP_PASSWORD is set, so the app asks for it. */
export const passwordRequired = () => appPassword() !== null
