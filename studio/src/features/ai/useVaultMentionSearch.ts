import { useContext, useEffect, useState } from 'react'
import { QueryClientContext, useQuery, type QueryClient } from '@tanstack/react-query'
import { listAssets, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AgentMentionItem } from './agentMentionData'

// The quick picker preloads one page. Query the local index only when that page was full.
export function useVaultMentionSearch(query: string, base: AgentMentionItem[], fallback: QueryClient) {
  const client = useContext(QueryClientContext)
  const term = query && base.filter((item) => item.kind === 'asset').length >= 60 ? query : ''
  const [settled, setSettled] = useState('')
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(term), 180)
    return () => window.clearTimeout(timer)
  }, [term])
  const ready = Boolean(term && client && term === settled)
  const result = useQuery({
    queryKey: ['agent', 'mention-asset-search', term],
    enabled: ready,
    staleTime: 20_000,
    gcTime: 30_000,
    retry: false,
    queryFn: async ({ signal }): Promise<AgentMentionItem[]> => {
      const page = await listAssets({ q: term, limit: 40 }, signal)
      return (page.items ?? []).map((item) => ({
        kind: 'asset', id: item.id, title: item.title?.trim() || item.id,
        subtitle: item.summary?.trim() || undefined, mediaKind: item.blob?.media_kind,
        thumbUrl: item.thumb_url || resolveAssetMediaUrl(item.id, 'thumb256'),
        sourceType: item.source_type,
      }))
    },
  }, client ?? fallback)
  return {
    items: term ? result.data : undefined,
    error: ready && result.isError,
    pending: Boolean(term && client && (!ready || result.isLoading)),
    retry: () => { if (ready) void result.refetch() },
  }
}
