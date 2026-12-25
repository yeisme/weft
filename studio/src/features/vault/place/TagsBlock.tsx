import { useMemo, useRef, useState } from 'react'
import { Plus, Sparkles, X } from 'lucide-react'
import type { AssetDTO } from '../../../api/types.gen'
import { useI18n } from '../../../i18n'
import { TagPicker, taggedBy, useTagging } from './TagPicker'

interface TagsBlockProps {
  /** One asset or several. With several, a tag that only some of them have is drawn as an outline. */
  assets: readonly AssetDTO[]
  readOnly: boolean
  onFilter?: (tag: string) => void
  /** Tags the Agent proposes. They count for nothing until they are pressed. */
  suggested?: readonly string[]
  onSuggest?: () => void
  onDismiss?: (tags: readonly string[]) => void
  busy?: boolean
}

export function TagsBlock({ assets, readOnly, onFilter, suggested = [], onSuggest, onDismiss, busy = false }: TagsBlockProps) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const { add, drop } = useTagging(assets)
  const addRef = useRef<HTMLButtonElement>(null)
  const [picking, setPicking] = useState(false)
  const counts = useMemo(() => taggedBy(assets), [assets])
  const labels = [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)!)
  const take = async (tags: readonly string[]) => { if (await add(tags)) onDismiss?.(tags) }

  return (
    <section data-testid="panel-tags">
      <h3>
        {t('inspector.tags')}
        {onSuggest && !readOnly && (
          <button type="button" className="weft-icon-btn" data-size="sm" disabled={busy} aria-label={t('inspector.autoTag')} title={t('inspector.autoTag')} onClick={onSuggest}><Sparkles size={14} strokeWidth={1.8} /></button>
        )}
      </h3>
      <div className="weft-panel-chips">
        {labels.map((label) => {
          const n = counts.get(label)!
          const some = n < assets.length
          return (
            <span key={label} className="weft-tagchip" data-some={some || undefined}>
              <button type="button" title={some ? (zh ? `${n} 个有这个标签，点一下让全部都有` : `${n} have it. Click to give it to all.`) : label} onClick={() => (some && !readOnly ? void add([label]) : onFilter?.(label))}>
                <span>{label}</span>{some && <small>{n}</small>}
              </button>
              {!readOnly && <button type="button" className="weft-tagchip-off" aria-label={zh ? `去掉 ${label}` : `Remove ${label}`} onClick={() => void drop(label)}><X size={10} strokeWidth={3} /></button>}
            </span>
          )
        })}
        {!readOnly && <button ref={addRef} type="button" className="weft-tagchip-add" data-testid="panel-add-tag" aria-label={zh ? '加标签' : 'Add a tag'} aria-expanded={picking} onClick={() => setPicking((on) => !on)}><Plus size={14} strokeWidth={2} /></button>}
        {readOnly && !labels.length && <span className="weft-panel-none">{zh ? '没有标签' : 'No tags'}</span>}
      </div>
      {suggested.length > 0 && (
        <div className="weft-panel-chips weft-panel-hints" role="group" aria-label={t('inspector.suggestedTags')}>
          {suggested.map((tag) => <button key={tag} type="button" onClick={() => void take([tag])}><Plus size={12} strokeWidth={2.2} aria-hidden="true" />{tag}</button>)}
          {suggested.length > 1 && <button type="button" data-all onClick={() => void take(suggested)}>{t('inspector.applyAll')}</button>}
        </div>
      )}
      <TagPicker open={picking} assets={assets} anchorRef={addRef} onClose={() => setPicking(false)} />
    </section>
  )
}
