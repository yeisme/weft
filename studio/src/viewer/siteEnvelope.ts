export interface ShareSiteEnvelope {
  schema: 'weft.site.v3'
  pack_id: string
  version: number
  visibility: 'public' | 'unlisted' | 'sealed'
  teaser?: { title?: { 'zh-CN'?: string; en?: string }; summary?: { 'zh-CN'?: string; en?: string } }
}

export function parseShareSiteEnvelope(value: unknown): ShareSiteEnvelope {
  if (!value || typeof value !== 'object') throw new Error('Invalid share metadata')
  const site = value as Partial<ShareSiteEnvelope>
  if (site.schema !== 'weft.site.v3' || typeof site.pack_id !== 'string' || !/^[a-f0-9]{32}$/i.test(site.pack_id) || typeof site.version !== 'number' || !Number.isInteger(site.version) || site.version < 1 || (site.visibility !== 'public' && site.visibility !== 'unlisted' && site.visibility !== 'sealed')) {
    throw new Error('Invalid share metadata')
  }
  return site as ShareSiteEnvelope
}
