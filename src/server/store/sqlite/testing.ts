import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { Layer } from 'effect'

import { makeSqliteStore, openDatabase } from '.'
import { migrateDatabase } from '../../../../server/migrate'
import { Store } from '../Store'

/** A migrated database in a temp folder, for tests. Every row hangs off a user, so `reset` is one delete. */
export async function testDatabase() {
  const path = join(mkdtempSync(join(tmpdir(), 'job-tracker-')), 'test.db')
  await migrateDatabase(path)
  const { client, db } = await openDatabase(path)
  return {
    path,
    layer: Layer.succeed(Store, Store.of(makeSqliteStore(db))),
    reset: async () => {
      await client.execute('delete from users')
    },
    close: () => client.close(),
  }
}
