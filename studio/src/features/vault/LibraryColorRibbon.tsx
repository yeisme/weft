import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, RefreshCw, X } from 'lucide-react'
import { getVaultFacets } from '../../api/endpoints/vault'
import { getSwatchLabel, PAPER_SWATCHES } from '../../design/swatches'
import { useI18n } from '../../i18n'
import { useGalleryT } from '../../i18n/m18GalleryCopy'
import { useM20VaultT } from '../../i18n/m20VaultCopy'
import { queryKeys } from '../../state/queryClient'
import { clusterHueBuckets, saveColorRibbonOpen } from './colorFormat'
import { hasQueryPredicate, parseQueryTokens, toggleQueryPredicate } from './querySyntax'

const TONES = ['warm', 'cool', 'mono'] as const
type Tone = (typeof TONES)[number]
const NO_COLORS: readonly string[] = []

interface LibraryColorRibbonProps {
  query: string
  onChangeQuery: (next: string) => void
}

function withoutColorPredicate(query: string): string {
  return parseQueryTokens(query)
    .filter((token) => !(token.isPredicate && !token.negated && token.field === 'color'))
    .map((token) => token.raw)
    .join(' ')
    .trim()
}

/** Collapsible colour spectrum ribbon (#14) with outside-click, Escape, and mutually-exclusive dismissal. */
export function LibraryColorRibbon({ query, onChangeQuery }: LibraryColorRibbonProps) {
  const { locale } = useI18n()
  const g = useGalleryT()
  const v = useM20VaultT()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const facetsQuery = useQuery({
    queryKey: queryKeys.vaultFacets,
    queryFn: ({ signal }) => getVaultFacets(signal),
    staleTime: 30_000,
    retry: false,
  })
  const topColors = facetsQuery.data?.top_colors ?? NO_COLORS
  const approxCount = facetsQuery.data?.total ?? 0
  const buckets = useMemo(() => clusterHueBuckets(topColors), [topColors])

  const activeBucket = buckets.find((bucket) => hasQueryPredicate(query, 'color', bucket.hex))
  const activePaper = PAPER_SWATCHES.find((swatch) => hasQueryPredicate(query, 'color', swatch.hex))
  const activeTone = TONES.find((tone) => hasQueryPredicate(query, 'color', tone))
  const hasColorFilter = Boolean(activeBucket || activePaper || activeTone)

  useLayoutEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    const onClosePopovers = (e: Event) => {
      if ((e as CustomEvent<{ except?: string }>).detail?.except !== 'color') setOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    window.addEventListener('weft:close-popovers', onClosePopovers)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('weft:close-popovers', onClosePopovers)
    }
  }, [open])

  const toggleOpen = () => {
    const next = !open
    if (next && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('weft:close-popovers', { detail: { except: 'color' } }))
    }
    setOpen(next)
    saveColorRibbonOpen(next)
  }
  const pick = (value: string) => onChangeQuery(toggleQueryPredicate(query, 'color', value))
  const clear = () => onChangeQuery(withoutColorPredicate(query))

  const toneLabel: Record<Tone, string> = { warm: g('ribbon.warm'), cool: g('ribbon.cool'), mono: g('ribbon.mono') }
  const pillClass = (active: boolean) =>
    `inline-flex h-11 shrink-0 whitespace-nowrap cursor-pointer items-center gap-1 rounded-full px-3 text-[11px] font-medium transition-colors duration-[var(--dur-micro)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] md:h-7 md:px-2.5 ${
      active ? 'bg-[var(--ink)] text-[var(--accent-fg)]' : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
    }`

  return (
    <div ref={rootRef} data-testid="library-color-ribbon" data-open={open ? 'true' : undefined} className="relative inline-flex shrink-0 items-center">
      <div className="flex items-center gap-2">
        <button
          ref={triggerRef}
          type="button"
          data-testid="library-color-ribbon-toggle"
          aria-expanded={open}
          aria-label={g('ribbon.toggle')}
          title={g('ribbon.toggle')}
          aria-controls="library-color-spectrum"
          onClick={toggleOpen}
          className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-full bg-[var(--bg-surface)] px-3 text-[11px] font-medium text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] md:h-7 md:px-2.5"
        >
          <span aria-hidden="true" className="flex items-center gap-0.5">
            {buckets.slice(0, 5).map((bucket) => (
              <span key={bucket.hue} className="h-2 w-2 rounded-full" style={{ backgroundColor: bucket.hex }} />
            ))}
            {buckets.length === 0 && <span className="h-2 w-2 rounded-full bg-[var(--line-strong)]" />}
          </span>
          <span>{g('ribbon.toggle')}</span>
          <ChevronDown className={`h-3 w-3 transition-transform duration-[var(--dur-popover)] ${open ? 'rotate-180' : ''}`} />
        </button>
        {facetsQuery.isError && (
          <button type="button" data-testid="library-color-ribbon-retry" onClick={() => void facetsQuery.refetch()} className="inline-flex h-11 items-center gap-1 rounded-full px-2 text-[10px] font-medium text-[var(--danger)] hover:bg-[var(--danger-bg)] md:h-7">
            <RefreshCw className="h-3 w-3" />
            <span>{g('ribbon.unavailable')}</span>
          </button>
        )}
        {hasColorFilter && (
          <button type="button" data-testid="ribbon-clear" title={v('color.clearFilter')} onClick={clear} className="inline-flex h-11 cursor-pointer items-center gap-1 rounded-full px-3 text-[11px] font-medium text-[var(--signal)] transition-colors hover:bg-[var(--signal-bg)] md:h-7 md:px-2">
            <X className="h-3 w-3" />
            <span>{g('ribbon.clear')}</span>
          </button>
        )}
      </div>

      {open && (
        <div
          id="library-color-spectrum"
          role="group"
          aria-label={g('ribbon.toggle')}
          className="absolute left-0 top-full z-[var(--z-nested-popover)] mt-1.5 flex min-w-[320px] max-w-[min(640px,92vw)] items-center overflow-x-auto rounded-[12px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-2.5 py-2 shadow-[var(--shadow-popover)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {facetsQuery.isError && (
            <div data-testid="library-color-ribbon-error" role="status" className="mr-2 shrink-0 rounded-[8px] bg-[var(--danger-bg)] px-2 py-1 text-[10px] text-[var(--danger)]">
              {g('ribbon.error')}
            </div>
          )}
          <div className="flex shrink-0 items-start gap-0.5">
            {buckets.map((bucket) => {
              const active = activeBucket?.hue === bucket.hue
              return (
                <button
                  key={bucket.hue}
                  type="button"
                  data-testid={`ribbon-hue-${bucket.hue}`}
                  title={bucket.hex}
                  aria-pressed={active}
                  aria-label={g('ribbon.hueAria', { deg: bucket.hue, count: approxCount })}
                  onClick={() => pick(bucket.hex)}
                  className="flex h-12 w-11 cursor-pointer flex-col items-center justify-start gap-0.5 rounded-[8px] transition-colors hover:bg-[var(--bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] md:h-11 md:w-11"
                >
                  <span
                    className={`mt-1 block h-7 w-7 rounded-full ring-offset-2 ring-offset-[var(--bg-surface)] transition-shadow ${
                      active ? 'ring-2 ring-[var(--signal)]' : 'ring-1 ring-[var(--line-control)]'
                    }`}
                    style={{ backgroundColor: bucket.hex }}
                  />
                  <span className="font-mono text-[9px] tabular-nums text-[var(--ink-3)]">{bucket.hue}°</span>
                </button>
              )
            })}
          </div>

          <span aria-hidden="true" className="mx-2 h-6 w-px shrink-0 bg-[var(--line)]" />

          <div className="flex shrink-0 items-center gap-1">
            {TONES.map((tone) => (
              <button
                key={tone}
                type="button"
                data-testid={`ribbon-tone-${tone}`}
                aria-pressed={activeTone === tone}
                onClick={() => pick(tone)}
                className={pillClass(activeTone === tone)}
              >
                {toneLabel[tone]}
              </button>
            ))}
          </div>

          <span aria-hidden="true" className="mx-2 h-6 w-px shrink-0 bg-[var(--line)]" />

          <div role="group" aria-label={v('color.paperSwatches')} data-testid="ribbon-paper-swatches" className="flex shrink-0 items-center gap-1">
            {PAPER_SWATCHES.slice(0, 6).map((swatch) => {
              const active = activePaper?.id === swatch.id
              const label = getSwatchLabel(swatch.hex, locale)
              return (
                <button
                  key={swatch.id}
                  type="button"
                  data-testid={`ribbon-paper-${swatch.id}`}
                  aria-pressed={active}
                  aria-label={label}
                  title={v('color.swatchMatchTooltip', { hex: `${label} (${swatch.hex})`, count: approxCount })}
                  onClick={() => pick(swatch.hex)}
                  style={{ backgroundColor: swatch.hex }}
                  className={`h-5 w-5 shrink-0 cursor-pointer rounded-full transition-transform hover:scale-110 ${active ? 'ring-2 ring-[var(--signal)] ring-offset-2 ring-offset-[var(--bg-surface)]' : 'ring-1 ring-[var(--line-control)]'}`}
                />
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
