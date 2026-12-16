import { describe, expect, it } from 'vitest'
import { parseShareSiteEnvelope } from './siteEnvelope'

describe('parseShareSiteEnvelope', () => {
  const valid = { schema: 'weft.site.v3', pack_id: '00'.repeat(16), version: 1, visibility: 'unlisted' }

  it('accepts the supported envelope', () => {
    expect(parseShareSiteEnvelope(valid)).toMatchObject(valid)
  })

  it('rejects unknown or malformed envelopes', () => {
    for (const value of [{ ...valid, schema: 'weft.site.v4' }, { ...valid, visibility: 'private' }, { ...valid, pack_id: 'bad' }, { ...valid, version: 0 }, null]) {
      expect(() => parseShareSiteEnvelope(value)).toThrow('Invalid share metadata')
    }
  })
})
