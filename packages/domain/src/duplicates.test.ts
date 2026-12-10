import { describe, expect, it } from 'vitest'

import { aliasForMerge, likelyDuplicates, mergedStatus, resolveCompany } from './duplicates'

const app = (id: string, company: string, companyDomain: string | null = null) => ({ id, company, companyDomain })

describe('likelyDuplicates', () => {
  const acme = app('a', 'Acme')
  it('suggests the same company under another spelling, a longer name, or the same domain', () => {
    const others = [
      app('b', 'ACME, Inc.'),
      app('c', 'Acme Robotics'),
      app('d', 'Globex', 'acme.com'),
      app('e', 'Globex'),
      acme,
    ]
    expect(likelyDuplicates({ ...acme, companyDomain: 'acme.com' }, others, []).map((o) => o.id)).toEqual([
      'b',
      'c',
      'd',
    ])
  })

  it('doesn’t treat a short shared prefix as the same company', () => {
    expect(likelyDuplicates(app('a', 'Box'), [app('b', 'Boxed')], [])).toEqual([])
  })

  it('uses links from earlier merges', () => {
    const aliases = [{ key: 'initech', label: 'Initech', company: 'Acme' }]
    expect(likelyDuplicates(app('a', 'Acme'), [app('b', 'Initech')], aliases).map((o) => o.id)).toEqual(['b'])
  })
})

describe('company links', () => {
  it('remembers the merged-away name and domain, and resolves them back', () => {
    const alias = aliasForMerge(app('s', 'Acme Robotics'), app('t', 'Acme'))
    const aliases = alias ? [alias] : []
    expect(resolveCompany({ company: 'ACME Robotics, Inc.', companyDomain: null }, aliases).company).toBe('Acme')
    expect(resolveCompany({ company: 'Globex', companyDomain: null }, aliases).company).toBe('Globex')
  })

  it('records nothing for two spellings of the same name', () => {
    expect(aliasForMerge(app('s', 'Acme Inc'), app('t', 'Acme'))).toBeNull()
  })
})

describe('mergedStatus', () => {
  it('follows the email rules instead of whichever row changed last', () => {
    expect(mergedStatus('interviewing', 'rejected')).toBe('rejected')
    expect(mergedStatus('offer', 'rejected')).toBe('offer')
    expect(mergedStatus('interviewing', 'applied')).toBe('interviewing')
    expect(mergedStatus('withdrawn', 'interviewing')).toBe('withdrawn')
    expect(mergedStatus('applied', 'offer')).toBe('offer')
  })
})
