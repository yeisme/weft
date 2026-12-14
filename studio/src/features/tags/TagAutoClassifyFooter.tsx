import { Sparkles } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import type { TagsAiT } from './TagAutoClassifySections'

export interface TagAutoClassifyFooterProps {
  selectedCount: number
  groups: number
  merges: number
  assets: number
  /** True once the user pressed Apply and is now reviewing the explicit confirmation. */
  confirming: boolean
  applying: boolean
  readOnly: boolean
  t: TagsAiT
  onCancel: () => void
  onStartConfirm: () => void
  onBack: () => void
  onConfirm: () => void
}

/**
 * Footer of the AI auto-organize drawer. It is a two-step commit: "Apply selected" only reveals an
 * explicit confirmation summary of the individual items that will be written; nothing is sent to
 * the server until "Confirm apply" is pressed.
 */
export function TagAutoClassifyFooter({
  selectedCount,
  groups,
  merges,
  assets,
  confirming,
  applying,
  readOnly,
  t,
  onCancel,
  onStartConfirm,
  onBack,
  onConfirm,
}: TagAutoClassifyFooterProps) {
  const canApply = selectedCount > 0 && !readOnly && !applying

  return (
    <>
      {confirming && (
        <div
          role="group"
          aria-label={t('tagsAi.confirmTitle')}
          data-testid="tag-auto-classify-confirm-summary"
          className="rounded-[12px] border border-[var(--line-strong)] bg-[var(--bg-well)] px-3 py-2.5 text-[11px] text-[var(--ink-2)]"
        >
          <p className="font-medium text-[var(--ink)]">{t('tagsAi.confirmTitle')}</p>
          <p className="mt-0.5 leading-relaxed">
            {t('tagsAi.confirmBody', { groups, merges, assets })}
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
        <div className="min-w-0 text-[11px] text-[var(--ink-2)]">
          <p data-testid="tag-auto-classify-selected" className="font-medium text-[var(--ink)]">
            {t('tagsAi.selected', { count: selectedCount })}
          </p>
          <p className="text-[10.5px] text-[var(--ink-3)]">
            {t('tagsAi.selectedBreakdown', {
              groups,
              merges,
              assets,
            })}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" onClick={onCancel} disabled={applying}>
            {t('tagsAi.cancel')}
          </Button>
          {confirming ? (
            <>
              <Button
                size="sm"
                variant="ghost"
                onClick={onBack}
                disabled={applying}
                data-testid="tag-auto-classify-confirm-back"
              >
                {t('tagsAi.confirmBack')}
              </Button>
              <Button
                size="sm"
                variant="primary"
                onClick={onConfirm}
                loading={applying}
                disabled={!canApply}
                data-testid="tag-auto-classify-confirm"
              >
                {applying ? t('tagsAi.applying') : t('tagsAi.confirmApply')}
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant="primary"
              onClick={onStartConfirm}
              disabled={!canApply}
              data-testid="tag-auto-classify-apply"
              title={selectedCount === 0 ? t('tagsAi.applyNone') : t('tagsAi.undoHint')}
            >
              <Sparkles className="h-3.5 w-3.5" />
              {t('tagsAi.apply')}
            </Button>
          )}
        </div>
      </div>
    </>
  )
}
