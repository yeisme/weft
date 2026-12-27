import { CornerDownLeft } from 'lucide-react'
import { normalizeSearchEntityKind, type SearchHitDTO } from '../../api/endpoints/search'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { Marked, searchedWords } from './Marked'
import { searchKind } from './searchKinds'
import { formatReadableSnippet, formatSearchMetaChips } from './searchMetaFormat'

/** One of the results a little larger, so that nobody has to open it to know whether it is the one. */
export function SearchPreviewPane({ hit, query, onOpen }: { hit: SearchHitDTO; query: string; onOpen: (hit: SearchHitDTO) => void }) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const kind = normalizeSearchEntityKind(hit.entity_kind)
  const { icon, ...name } = searchKind(kind)
  const words = searchedWords(hit, query)
  const picture = typeof hit.meta?.thumb_url === 'string' ? hit.meta.thumb_url : ''
  return (
    <aside data-testid="search-preview-pane" aria-label={zh ? '预览' : 'Preview'} className="weft-found-preview">
      <div className="weft-plate-face">{picture ? <img src={picture} alt="" /> : <span className="weft-found-sign">{icon}</span>}</div>
      <h2><Marked text={hit.title || hit.id} words={words} /></h2>
      <small>{[zh ? name.zh : name.en, ...formatSearchMetaChips(kind, hit.meta, t, locale)].join(' · ')}</small>
      {hit.snippet && <p><Marked text={formatReadableSnippet(hit.snippet)} words={words} /></p>}
      <Button size="sm" onClick={() => onOpen(hit)}><CornerDownLeft size={14} aria-hidden="true" />{zh ? '打开' : 'Open'}</Button>
    </aside>
  )
}
