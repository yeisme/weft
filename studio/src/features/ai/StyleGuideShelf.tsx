import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { AlertTriangle, Copy, Eye, Search } from 'lucide-react'
import { listPacks, v3InteropQueryKeys, type PackSummaryDTO, type StyleGuideDTO } from '../../api/endpoints/v3Interop'
import { formatActionError } from '../../api/errorMessage'
import { Kinds } from '../../components/page/PageBar'
import { Part, Say } from '../../components/page/Part'
import { Plate } from '../../components/page/Plate'
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu'
import { Skeleton } from '../../components/ui/Skeleton'
import { host } from '../../host'
import { useV3InteropT } from '../../i18n/v3InteropCopy'
import { useUIStore } from '../../state/ui'
import { StyleGuidePlate } from './StyleGuidePlate'
import { StyleGuidePreview } from './StyleGuidePreview'
import { useDebouncedValue } from './useDebouncedValue'
import { guideCategoryLabel, styleGuideCategories } from './v3InteropModel'
import './connectPages.css'

/** The style guides, read-only: the curated ones and whatever `${WEFT_DATA}/packs/<slug>/` adds, searched by the daemon. */
export function StyleGuideShelf({ allGuides, packs }: { allGuides: StyleGuideDTO[]; packs: PackSummaryDTO[] }) {
  const t = useV3InteropT()
  const pushToast = useUIStore((s) => s.pushToast)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')
  const [openGuide, setOpenGuide] = useState<StyleGuideDTO | null>(null)
  const menu = useContextMenu<StyleGuideDTO>()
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
  const chosen = menu.menu.data

  const copy = async (guide: StyleGuideDTO) => {
    try {
      await host.copyText(guide.content_md)
      pushToast({ tone: 'success', title: t('packs.mdCopied', { name: guide.name }) })
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.copyFailed')) })
    }
  }

  return (
    <>
      <Part name={t('packs.title')} count={guides.length || undefined} note={t('packs.standfirst')} testId="style-guide-shelf">
        <div className="weft-guide-bar">
          <Kinds label={t('packs.tagAria')} value={category} onChange={setCategory} options={[
            { value: 'all', label: t('connect.filterAll'), testId: 'style-guide-tag-all' },
            ...categories.map((c) => ({ value: c.value, label: guideCategoryLabel(c.value, t), count: c.count, testId: `style-guide-tag-${c.value}` })),
          ]} />
          <label className="weft-search">
            <Search size={14} aria-hidden="true" />
            <input type="search" className="weft-bare-input" value={query} data-testid="style-guide-search" aria-label={t('packs.search')} placeholder={t('packs.search')} onChange={(e) => setQuery(e.target.value)} />
          </label>
        </div>
        {packsQuery.isError && (
          <Say tone="bad" role="status" testId="style-guides-error" icon={<AlertTriangle size={15} aria-hidden="true" />}>
            <span>{t('common.unavailable')}</span>
            <button type="button" className="weft-tool" onClick={() => void packsQuery.refetch()}>{t('common.retry')}</button>
          </Say>
        )}
        {packsQuery.isLoading && <div className="py-3" aria-busy="true"><Skeleton shape="block" h={140} radius={6} /></div>}
        {packsQuery.isSuccess && guides.length === 0 && <p className="weft-part-none">{t('packs.empty')}</p>}
        <div className="weft-wall">
          {guides.map((g) => (
            <Plate key={g.slug} testId={`style-guide-${g.slug}`} openTestId={`style-guide-preview-${g.slug}`} moreTestId={`style-guide-more-${g.slug}`}
              name={g.name} face={<StyleGuidePlate guide={g} t={t} />} onOpen={() => setOpenGuide(g)} onMenu={(at) => menu.openAt(at.x, at.y, g)}
              facts={<span className="weft-guide-line">{[guideCategoryLabel(g.category, t), g.source !== 'builtin' && g.source, g.summary].filter(Boolean).join(' · ')}</span>} />
          ))}
        </div>
      </Part>

      {packs.length > 0 && (
        <Part name={t('packs.installed')} count={packs.length}>
          {packs.map((p) => (
            <div key={p.slug} className="weft-line" data-still="">
              <div className="weft-line-words"><b className="weft-code-name">{p.slug}</b></div>
              <div className="weft-line-facts"><span>{t('packs.packCounts', { guides: p.style_guide_count, templates: p.template_count, tokens: p.token_set_count })}</span></div>
            </div>
          ))}
        </Part>
      )}

      <ContextMenu open={menu.menu.open} x={menu.menu.x} y={menu.menu.y} onClose={menu.closeMenu} ariaLabel={chosen?.name} testId="style-guide-menu" items={chosen ? [
        { id: 'open', label: t('packs.preview'), icon: <Eye size={16} />, onSelect: () => setOpenGuide(chosen) },
        { id: 'copy', label: t('packs.copyMd'), icon: <Copy size={16} />, onSelect: () => void copy(chosen) },
      ] : []} />
      <StyleGuidePreview guide={openGuide} onClose={() => setOpenGuide(null)} />
    </>
  )
}
