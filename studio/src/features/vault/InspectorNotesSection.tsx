import { useRef } from 'react'
import { RefreshCw, Sparkles } from 'lucide-react'
import type { AssetDTO } from '../../api/types.gen'
import type { TranslationDTO } from '../../api/endpoints/translate'
import { MarkdownMentionPopover } from '../../components/markdown/MarkdownMentionPopover'
import { AssetTranslationFields } from '../../components/translation/AssetTranslationFields'
import { BilingualBar, type BilingualViewMode } from '../../components/translation/BilingualBar'
import { useI18n } from '../../i18n'
import { useMdBuildT } from '../../i18n/mdBuildCopy'

interface InspectorNotesSectionProps {
  asset: AssetDTO
  readOnly: boolean
  busyAi: boolean
  translations: TranslationDTO[]
  translationsUnavailable: boolean
  onRetryTranslations: () => void
  bilingualView: BilingualViewMode
  onBilingualView: (view: BilingualViewMode) => void
  summaryDraft: string
  onSummaryDraft: (value: string) => void
  onSummaryCommit: (value: string) => void
  noteDraft: string
  onNoteDraft: (value: string) => void
  onNoteCommit: (value: string) => void
  onSummarize: () => void
  onRefreshUrl?: () => void
}

const TEXTAREA_CLASS =
  'w-full resize-none rounded-[5px] border border-[var(--line)] bg-[var(--bg-surface)] p-2 text-[11px] leading-relaxed text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none'
const LABEL_CLASS = 'text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]'

/** Bilingual switcher plus the summary and note editors (the note keeps @-mention support). */
export function InspectorNotesSection({
  asset,
  readOnly,
  busyAi,
  translations,
  translationsUnavailable,
  onRetryTranslations,
  bilingualView,
  onBilingualView,
  summaryDraft,
  onSummaryDraft,
  onSummaryCommit,
  noteDraft,
  onNoteDraft,
  onNoteCommit,
  onSummarize,
  onRefreshUrl,
}: InspectorNotesSectionProps) {
  const { t } = useI18n()
  const { mbt } = useMdBuildT()
  const noteTextareaRef = useRef<HTMLTextAreaElement>(null)
  const mentionOpenRef = useRef(false)
  const activeLocaleView =
    bilingualView === 'zh-CN' || bilingualView === 'en' ? bilingualView : null
  const activeTranslation = activeLocaleView
    ? translations.find((item) => item.locale === activeLocaleView)
    : undefined

  return (
    <section className="space-y-2 border-b border-[var(--line)] py-3">
      {translationsUnavailable && (
        <div data-testid="asset-inspector-translations-error" role="status" className="flex items-center justify-between gap-2 rounded-[8px] bg-[var(--danger-bg)] px-2 py-1.5 text-[10px] text-[var(--ink-2)]">
          <span>{t('inspector.translationsUnavailable')}</span>
          <button type="button" data-testid="asset-inspector-translations-retry" onClick={onRetryTranslations} className="inline-flex shrink-0 items-center gap-1 font-medium text-[var(--signal)] hover:underline cursor-pointer">
            <RefreshCw className="h-3 w-3" />
            {t('inspector.retryTranslations')}
          </button>
        </div>
      )}
      <BilingualBar
        entityType="asset"
        entityId={asset.id}
        activeView={bilingualView}
        onChangeView={onBilingualView}
        translations={translations}
        readOnly={readOnly}
        compact
        allowBilingualSplit={false}
      />

      {activeLocaleView ? (
        <AssetTranslationFields
          assetId={asset.id}
          targetLocale={activeLocaleView}
          translation={activeTranslation}
          readOnly={readOnly}
        />
      ) : (
        <>
          <div className="flex items-center justify-between pt-1">
            <span className={LABEL_CLASS}>{t('inspector.summary')}</span>
            {!readOnly && (
              <div className="flex items-center gap-1">
                {onRefreshUrl && (
                  <button
                    type="button"
                    data-testid="asset-inspector-refresh-url-btn"
                    disabled={busyAi}
                    onClick={onRefreshUrl}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:opacity-40"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>{t('inspector.refreshUrl')}</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={busyAi}
                  onClick={onSummarize}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[10px] font-medium text-[var(--signal)] hover:bg-[var(--signal-bg)] disabled:opacity-40"
                >
                  <Sparkles className="h-3 w-3" />
                  <span>{t('inspector.summarize')}</span>
                </button>
              </div>
            )}
          </div>
          <textarea
            rows={2}
            disabled={readOnly}
            value={summaryDraft}
            onChange={(e) => onSummaryDraft(e.target.value)}
            onBlur={() => onSummaryCommit(summaryDraft)}
            placeholder={t('inspector.summaryPlaceholder')}
            className={TEXTAREA_CLASS}
          />

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className={LABEL_CLASS}>{t('inspector.notes')}</span>
            {!readOnly && <span className="truncate text-[10px] text-[var(--ink-3)]">{mbt('inspector.mentionHint')}</span>}
          </div>
          <textarea
            ref={noteTextareaRef}
            data-testid="asset-inspector-note-textarea"
            rows={3}
            disabled={readOnly}
            value={noteDraft}
            onChange={(e) => onNoteDraft(e.target.value)}
            onBlur={() => {
              // Blur while the mention popover is open must not save a half-typed mention.
              if (!mentionOpenRef.current) onNoteCommit(noteDraft)
            }}
            placeholder={t('inspector.notePlaceholder')}
            className={TEXTAREA_CLASS}
          />
          <MarkdownMentionPopover
            textareaRef={noteTextareaRef}
            value={noteDraft}
            onChange={onNoteDraft}
            enableSlash={false}
            disabled={readOnly}
            onOpenChange={(open) => {
              mentionOpenRef.current = open
            }}
          />
        </>
      )}
    </section>
  )
}
