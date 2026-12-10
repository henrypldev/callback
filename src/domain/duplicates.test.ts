import { describe, expect, it } from 'vitest'

import { aliasesForMerge, likelyDuplicates, resolveCompany } from './duplicates'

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
    const aliases = [{ kind: 'name' as const, key: 'initech', label: 'Initech', company: 'Acme' }]
    expect(likelyDuplicates(app('a', 'Acme'), [app('b', 'Initech')], aliases).map((o) => o.id)).toEqual(['b'])
  })
})

describe('company links', () => {
  it('remembers the merged-away name and domain, and resolves them back', () => {
    const aliases = aliasesForMerge(app('s', 'Acme Robotics', 'acmerobotics.com'), app('t', 'Acme', 'acme.com'))
    expect(resolveCompany({ company: 'Acme Robotics', companyDomain: null }, aliases).company).toBe('Acme')
    expect(resolveCompany({ company: 'Jane Doe', companyDomain: 'acmerobotics.com' }, aliases).company).toBe('Acme')
    expect(resolveCompany({ company: 'Globex', companyDomain: null }, aliases).company).toBe('Globex')
  })

  it('records nothing for two spellings of the same name and domain', () => {
    expect(aliasesForMerge(app('s', 'Acme Inc', 'acme.com'), app('t', 'Acme', 'acme.com'))).toEqual([])
  })
})
