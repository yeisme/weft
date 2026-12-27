import { RefreshCw } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import type { TagsAiT } from './TagAutoClassifySections'

export interface TagAutoClassifyFooterProps {
  selectedCount: number
  groups: number
  merges: number
  assets: number
  /** Somebody has asked for it, and now reads what will happen. */
  confirming: boolean
  applying: boolean
  analyzing: boolean
  readOnly: boolean
  t: TagsAiT
  onReanalyze: () => void
  onCancel: () => void
  onStartConfirm: () => void
  onBack: () => void
  onConfirm: () => void
}

/** In two steps: the first button only says what would happen, and the second one does it. */
export function TagAutoClassifyFooter({ selectedCount, groups, merges, assets, confirming, applying, analyzing, readOnly, t, onReanalyze, onCancel, onStartConfirm, onBack, onConfirm }: TagAutoClassifyFooterProps) {
  const can = selectedCount > 0 && !readOnly && !applying
  return (
    <div className="weft-tidy-foot">
      {confirming ? (
        <>
          <p role="group" aria-label={t('tagsAi.confirmTitle')} data-testid="tag-auto-classify-confirm-summary">{t('tagsAi.confirmBody', { groups, merges, assets })}</p>
          <Button variant="ghost" onClick={onBack} disabled={applying} data-testid="tag-auto-classify-confirm-back">{t('tagsAi.confirmBack')}</Button>
          <Button variant="primary" onClick={onConfirm} loading={applying} disabled={!can} data-testid="tag-auto-classify-confirm">{t(applying ? 'tagsAi.applying' : 'tagsAi.confirmApply')}</Button>
        </>
      ) : (
        <>
          <p data-testid="tag-auto-classify-selected">{t('tagsAi.selected', { count: selectedCount })}</p>
          <Button variant="ghost" onClick={onReanalyze} loading={analyzing} data-testid="tag-auto-classify-reanalyze">{!analyzing && <RefreshCw size={14} strokeWidth={1.8} />}{t('tagsAi.reanalyze')}</Button>
          <Button onClick={onCancel} disabled={applying}>{t('tagsAi.cancel')}</Button>
          <Button variant="primary" onClick={onStartConfirm} disabled={!can} data-testid="tag-auto-classify-apply" title={t(selectedCount === 0 ? 'tagsAi.applyNone' : 'tagsAi.undoHint')}>{t('tagsAi.apply')}</Button>
        </>
      )}
    </div>
  )
}
