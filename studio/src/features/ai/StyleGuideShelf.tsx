import { useState, type CSSProperties } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Eye, Search } from 'lucide-react'
import { listPacks, v3InteropQueryKeys, type PackSummaryDTO, type StyleGuideDTO } from '../../api/endpoints/v3Interop'
import { Button } from '../../components/ui/Button'
import { PartialDataNotice } from '../../components/ui/PartialDataNotice'
import { Skeleton } from '../../components/ui/Skeleton'
import { useV3InteropT, type V3InteropT } from '../../i18n/v3InteropCopy'
import { useUIStore } from '../../state/ui'
import { StyleGuidePlate } from './StyleGuidePlate'
import { StyleGuidePreview } from './StyleGuidePreview'
import { CopyButton, FilterChips, SectionHead } from './V3Primitives'
import { guideCategoryLabel, leadSpecimenCount, paletteDots, styleGuideCategories } from './v3InteropModel'
import { useDebouncedValue } from './useDebouncedValue'

/**
 * L1 declarative packs: the curated style guides plus whatever `${WEFT_DATA}/packs/<slug>/` adds,
 * searched and filtered server-side through `GET /api/v1/packs?q=&tag=`. Every card is a specimen
 * printed in its guide's own palette and type; the preview opens the whole guide in a dialog.
 */
export function StyleGuideShelf({ allGuides, packs }: { allGuides: StyleGuideDTO[]; packs: PackSummaryDTO[] }) {
  const t = useV3InteropT()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')
  const [openGuide, setOpenGuide] = useState<StyleGuideDTO | null>(null)
  const q = useDebouncedValue(query.trim(), 220)
  const tag = category === 'all' ? '' : category
  const packsQuery = useQuery({
    queryKey: v3InteropQueryKeys.packs(q, tag),
    queryFn: ({ signal }) => listPacks({ q, tag }, signal),
    placeholderData: keepPreviousData,
    retry: false,
  })
  const guides = packsQuery.data?.style_guides ?? []
  const categories = styleGuideCategories(allGuides.length > 0 ? allGuides : guides)
  const leadCount = leadSpecimenCount(guides.length)

  return (
    <section
      data-testid="style-guide-shelf"
      className="l8-ai-module min-w-0 space-y-3 rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--bg-surface)] p-4"
    >
      <SectionHead
        kicker={t('packs.kicker')}
        title={t('packs.title')}
        standfirst={t('packs.standfirst')}
        actions={<span className="at-folio">{t('packs.count', { count: guides.length })}</span>}
      />
      <label className="weft-field at-well flex h-9 items-center gap-2 rounded-[var(--radius-control)] px-3">
        <Search className="h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]" aria-hidden="true" />
        <input
          type="search"
          value={query}
          data-testid="style-guide-search"
          aria-label={t('packs.search')}
          placeholder={t('packs.search')}
          onChange={(e) => setQuery(e.target.value)}
          className="h-full min-w-0 flex-1 bg-transparent text-xs text-[var(--ink)] outline-none placeholder:text-[var(--ink-3)]"
        />
      </label>
      <FilterChips
        value={category}
        onChange={setCategory}
        ariaLabel={t('packs.tagAria')}
        testIdPrefix="style-guide-tag"
        options={[{ value: 'all', label: t('connect.filterAll') }, ...categories.map((c) => ({ value: c.value, label: guideCategoryLabel(c.value, t), count: c.count }))]}
      />
      {packsQuery.isError && (
        <PartialDataNotice
          testId="style-guides-error"
          body={t('common.unavailable')}
          retryLabel={t('common.retry')}
          onRetry={() => void packsQuery.refetch()}
        />
      )}
      {/* Two specimens per row from ~520px of this column, three from ~820px. On four columns the first few
          lead at double width, so the gallery has a rhythm and always ends on a full row. */}
      <div className="@container">
        <div className="grid grid-cols-1 gap-3 @min-[520px]:grid-cols-2 @min-[820px]:grid-cols-3 @min-[1080px]:grid-cols-4">
          {packsQuery.isLoading && [0, 1, 2, 3].map((i) => <Skeleton key={i} shape="block" h={236} radius={14} />)}
          {!packsQuery.isLoading && !packsQuery.isError && guides.length === 0 && (
            <p className="at-caption col-span-full">{t('packs.empty')}</p>
          )}
          {guides.map((g, idx) => (
            <SpecimenCard key={g.slug} guide={g} index={idx} lead={idx < leadCount} onOpen={() => setOpenGuide(g)} t={t} />
          ))}
        </div>
      </div>
      {packs.length > 0 && (
        <div className="space-y-1.5 border-t border-[var(--line)] pt-3">
          <div className="at-kicker">{t('packs.installed')}</div>
          <ul className="l8-ai-ledger">
            {packs.map((p) => (
              <li key={p.slug} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                <span className="font-mono text-[11px] text-[var(--ink)]">{p.slug}</span>
                <span className="at-folio">
                  {t('packs.packCounts', { guides: p.style_guide_count, templates: p.template_count, tokens: p.token_set_count })}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <StyleGuidePreview guide={openGuide} onClose={() => setOpenGuide(null)} />
    </section>
  )
}

function SpecimenCard({
  guide,
  index,
  lead,
  onOpen,
  t,
}: {
  guide: StyleGuideDTO
  index: number
  lead: boolean
  onOpen: () => void
  t: V3InteropT
}) {
  const pushToast = useUIStore((s) => s.pushToast)
  const dots = paletteDots(guide.palette_hint)
  return (
    <article
      data-testid={`style-guide-${guide.slug}`}
      style={{ '--v3-i': index } as CSSProperties}
      className={`v3-rise v3-specimen at-paper flex min-w-0 flex-col rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] ${
        lead ? '@min-[1080px]:col-span-2' : ''
      }`}
    >
      <div className="p-2 pb-0">
        <StyleGuidePlate guide={guide} t={t} />
      </div>
      <div className="flex flex-1 flex-col gap-1.5 px-3 pb-3 pt-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="at-kicker truncate">{guideCategoryLabel(guide.category, t)}</span>
          <span className="at-folio shrink-0">{guide.source === 'builtin' ? t('packs.builtin') : guide.source}</span>
        </div>
        <h4 className="at-title text-[15px]">{guide.name}</h4>
        <p className="at-caption line-clamp-2">{guide.summary}</p>
        {dots.length > 0 && (
          <div aria-label={t('packs.palette')} className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-0.5">
            {dots.map((c, i) => (
              <span key={`${c}-${i}`} className="inline-flex items-center gap-1 font-mono text-[10px] text-[var(--ink-3)]">
                <span className="v3-swatch h-3 w-3 rounded-full" style={{ backgroundColor: c }} />
                {c.toUpperCase()}
              </span>
            ))}
          </div>
        )}
        <div className="mt-auto flex items-center justify-end gap-1 pt-1.5">
          <Button size="xs" variant="ghost" aria-haspopup="dialog" data-testid={`style-guide-preview-${guide.slug}`} onClick={onOpen}>
            <Eye className="h-3 w-3" />
            <span>{t('packs.preview')}</span>
          </Button>
          <CopyButton
            text={guide.content_md}
            label={t('packs.copyMd')}
            testId={`style-guide-copy-${guide.slug}`}
            onCopied={() => pushToast({ tone: 'success', title: t('packs.mdCopied', { name: guide.name }) })}
          />
        </div>
      </div>
    </article>
  )
}
