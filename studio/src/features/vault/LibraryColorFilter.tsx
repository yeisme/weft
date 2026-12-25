import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { getVaultFacets } from '../../api/endpoints/vault'
import { useGalleryT } from '../../i18n/m18GalleryCopy'
import { queryKeys } from '../../state/queryClient'
import { clusterHueBuckets } from './colorFormat'
import { hasQueryPredicate, toggleQueryPredicate } from './querySyntax'

const TONES = ['warm', 'cool', 'mono'] as const
const NO_COLORS: readonly string[] = []

/** The colours this library really has, and three broad moods. */
export function LibraryColorFilter({ query, onChangeQuery }: { query: string; onChangeQuery: (next: string) => void }) {
  const g = useGalleryT()
  const facets = useQuery({
    queryKey: queryKeys.vaultFacets,
    queryFn: ({ signal }) => getVaultFacets(signal),
    staleTime: 30_000,
    retry: false,
  })
  const buckets = useMemo(() => clusterHueBuckets(facets.data?.top_colors ?? NO_COLORS), [facets.data?.top_colors])
  const count = facets.data?.total ?? 0
  const tone = { warm: g('ribbon.warm'), cool: g('ribbon.cool'), mono: g('ribbon.mono') }
  const pick = (value: string) => onChangeQuery(toggleQueryPredicate(query, 'color', value))

  if (facets.isError) {
    return (
      <button type="button" data-testid="library-color-retry" onClick={() => void facets.refetch()} className="weft-chip text-[var(--danger)]">
        <RefreshCw className="h-3.5 w-3.5" />{g('ribbon.unavailable')}
      </button>
    )
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {buckets.map((bucket) => (
        <button key={bucket.hue} type="button" data-testid={`filter-hue-${bucket.hue}`} title={bucket.hex}
          aria-pressed={hasQueryPredicate(query, 'color', bucket.hex)}
          aria-label={g('ribbon.hueAria', { deg: bucket.hue, count })}
          onClick={() => pick(bucket.hex)} className="weft-swatch" style={{ backgroundColor: bucket.hex }} />
      ))}
      {buckets.length > 0 && <span aria-hidden="true" className="mx-1 h-4 w-px bg-[var(--line-strong)]" />}
      {TONES.map((id) => (
        <button key={id} type="button" data-testid={`filter-tone-${id}`} aria-pressed={hasQueryPredicate(query, 'color', id)}
          onClick={() => pick(id)} className="weft-chip">{tone[id]}</button>
      ))}
    </div>
  )
}
