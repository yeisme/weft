import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { BookOpen, Columns2, Languages, Loader2, Sparkles } from 'lucide-react'
import {
  runTranslation,
  translationQueryKeys,
  type TranslateRunResponse,
  type TranslationDTO,
  type TranslationEntityType,
  type TranslationLocale,
} from '../../api/endpoints/translate'
import { useCraftT } from '../../i18n/craftCopy'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { GlossaryModal } from './GlossaryModal'

export type BilingualViewMode = 'original' | 'zh-CN' | 'en' | 'bilingual'

export interface BilingualBarProps {
  entityType: TranslationEntityType
  entityId: string
  activeView: BilingualViewMode
  onChangeView: (view: BilingualViewMode) => void
  translations: TranslationDTO[]
  bilingualTarget?: TranslationLocale
  readOnly?: boolean
  compact?: boolean
  allowBilingualSplit?: boolean
  onTranslated?: (res: TranslateRunResponse, targetLocale: TranslationLocale) => void
  dataUnavailable?: boolean
  onRetryData?: () => void
}

export function BilingualBar({
  entityType,
  entityId,
  activeView,
  onChangeView,
  translations,
  bilingualTarget,
  readOnly = false,
  compact = false,
  allowBilingualSplit = true,
  onTranslated,
  dataUnavailable = false,
  onRetryData,
}: BilingualBarProps) {
  const { locale, ct } = useCraftT()
  const { t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)

  const [translating, setTranslating] = useState(false)
  const [glossaryOpen, setGlossaryOpen] = useState(false)

  const byLocale = useMemo(() => {
    const map = new Map<string, TranslationDTO>()
    for (const item of translations) map.set(item.locale, item)
    return map
  }, [translations])

  const resolvedTargetLocale: TranslationLocale =
    activeView === 'zh-CN'
      ? 'zh-CN'
      : activeView === 'en'
        ? 'en'
        : bilingualTarget ?? (locale === 'zh-CN' ? 'en' : 'zh-CN')

  const activeTranslation =
    activeView === 'zh-CN' || activeView === 'en' ? byLocale.get(activeView) : undefined

  const handleRunTranslate = async () => {
    if (readOnly || translating) return
    setTranslating(true)
    try {
      const res = await runTranslation({
        entity_type: entityType,
        entity_id: entityId,
        target_locale: resolvedTargetLocale,
        persist: true,
      })
      void qc.invalidateQueries({
        queryKey: translationQueryKeys.entity(entityType, entityId),
      })
      const preserved = res.preserved_tokens ?? 0
      if (res.provider_mode === 'offline_glossary') {
        pushToast({
          tone: 'warning',
          title: ct('bilingual.offlineNotice'),
          description:
            preserved > 0 ? ct('bilingual.translatedTokens', { count: preserved }) : res.notice,
        })
      } else if (preserved > 0) {
        pushToast({
          tone: 'success',
          title: ct('bilingual.translatedTokens', { count: preserved }),
        })
      } else {
        pushToast({ tone: 'success', title: ct('bilingual.translatedSuccess') })
      }
      onTranslated?.(res, resolvedTargetLocale)
      if (activeView === 'original') {
        onChangeView(resolvedTargetLocale)
      }
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    } finally {
      setTranslating(false)
    }
  }

  const segments: Array<{ id: BilingualViewMode; label: string; dotLocale?: TranslationLocale }> = [
    { id: 'original', label: ct('bilingual.original') },
    { id: 'zh-CN', label: ct('bilingual.zhCN'), dotLocale: 'zh-CN' },
    { id: 'en', label: ct('bilingual.en'), dotLocale: 'en' },
    ...(allowBilingualSplit ? [{ id: 'bilingual' as const, label: ct('bilingual.split') }] : []),
  ]

  return (
    <div
      data-testid="bilingual-bar"
      className={`flex flex-wrap items-center justify-between gap-1.5 ${
        compact ? 'text-[10px]' : 'text-[11px]'
      }`}
    >
      {dataUnavailable && (
        <div data-testid="bilingual-data-error" role="status" className="flex w-full items-center justify-between gap-2 rounded-[6px] bg-[var(--danger-bg)] px-2 py-1 text-[10px] text-[var(--ink-2)]">
          <span>{ct('bilingual.dataUnavailable')}</span>
          {onRetryData && <button type="button" data-testid="bilingual-data-retry" onClick={onRetryData} className="font-medium text-[var(--signal)] hover:underline cursor-pointer">{ct('bilingual.retryData')}</button>}
        </div>
      )}
      {/* Segmented Version Switcher */}
      <div
        role="group"
        aria-label="Language versions"
        className="inline-flex items-center rounded-[5px] border border-[var(--line)] bg-[var(--bg-rail)] p-0.5"
      >
        {segments.map((seg) => {
          const tr = seg.dotLocale ? byLocale.get(seg.dotLocale) : undefined
          const selected = activeView === seg.id
          return (
            <button
              key={seg.id}
              type="button"
              data-testid={`bilingual-tab-${seg.id}`}
              aria-pressed={selected}
              title={tr?.stale ? ct('bilingual.staleTooltip') : undefined}
              onClick={() => onChangeView(seg.id)}
              className={`inline-flex items-center gap-1 rounded-[4px] px-2 py-0.5 font-medium transition-colors cursor-pointer ${
                selected
                  ? 'bg-[var(--bg-surface)] text-[var(--ink)] shadow-2xs'
                  : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
              }`}
            >
              {seg.id === 'bilingual' && <Columns2 className="h-3 w-3 shrink-0" />}
              <span>{seg.label}</span>
              {tr && (
                <span
                  data-testid={
                    tr.stale
                      ? `bilingual-stale-dot-${seg.dotLocale}`
                      : `bilingual-synced-dot-${seg.dotLocale}`
                  }
                  aria-label={tr.stale ? ct('bilingual.stale') : ct('bilingual.synced')}
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    tr.stale ? 'bg-[var(--star)]' : 'bg-[var(--ok)]'
                  }`}
                />
              )}
            </button>
          )
        })}
      </div>

      {/* Right Actions: Stale Hint + 1-Click AI Translate + Glossary */}
      <div className="flex items-center gap-1">
        {activeTranslation?.stale && !compact && (
          <span
            data-testid="bilingual-stale-badge"
            className="text-[10px] font-medium text-[var(--star)]"
          >
            {ct('bilingual.stale')}
          </span>
        )}
        {!readOnly && (
          <button
            type="button"
            data-testid="bilingual-ai-translate"
            disabled={translating}
            onClick={() => void handleRunTranslate()}
            title={`${ct('bilingual.aiTranslate')} (${resolvedTargetLocale === 'zh-CN' ? '中文' : 'English'})`}
            className="inline-flex h-6 items-center gap-1 rounded-[5px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 font-medium text-[var(--signal)] transition-colors hover:border-[var(--line-strong)] hover:bg-[var(--signal-bg)] disabled:opacity-50 cursor-pointer"
          >
            {translating ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Sparkles className="h-3 w-3" />
            )}
            <span>{translating ? ct('bilingual.translating') : ct('bilingual.aiTranslate')}</span>
          </button>
        )}
        <button
          type="button"
          data-testid="bilingual-glossary-btn"
          title={ct('bilingual.glossary')}
          aria-label={ct('bilingual.glossary')}
          onClick={() => setGlossaryOpen(true)}
          className="inline-flex h-6 items-center gap-1 rounded-[5px] border border-[var(--line)] bg-[var(--bg-surface)] px-1.5 text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)] cursor-pointer"
        >
          {compact ? <Languages className="h-3 w-3" /> : <BookOpen className="h-3 w-3" />}
          {!compact && <span>{ct('bilingual.glossary')}</span>}
        </button>
      </div>

      <GlossaryModal
        open={glossaryOpen}
        readOnly={readOnly}
        onClose={() => setGlossaryOpen(false)}
      />
    </div>
  )
}
