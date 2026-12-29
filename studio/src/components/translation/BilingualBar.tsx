import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, BookOpen, Loader2, Sparkles } from 'lucide-react'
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
import { Say } from '../page/Part'
import { Button } from '../ui/Button'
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

  const zh = locale === 'zh-CN'
  return (
    <div data-testid="bilingual-bar" className="flex flex-wrap items-center gap-x-1 gap-y-1.5">
      {dataUnavailable && (
        <div className="w-full">
          <Say tone="bad" role="status" testId="bilingual-data-error" icon={<AlertTriangle size={15} />}>
            <span>{ct('bilingual.dataUnavailable')}</span>
            {onRetryData && <Button size="xs" variant="secondary" data-testid="bilingual-data-retry" onClick={onRetryData}>{ct('bilingual.retryData')}</Button>}
          </Say>
        </div>
      )}
      <div role="group" aria-label={zh ? '语言版本' : 'Language versions'} className="weft-seg mr-auto">
        {segments.map((seg) => {
          const tr = seg.dotLocale ? byLocale.get(seg.dotLocale) : undefined
          return (
            <button key={seg.id} type="button" data-testid={`bilingual-tab-${seg.id}`} aria-pressed={activeView === seg.id} title={tr?.stale ? ct('bilingual.staleTooltip') : undefined} onClick={() => onChangeView(seg.id)}>
              {seg.label}
              {/* There is a translation. An outdated one stands out, one that is fine does not. */}
              {tr && <span data-testid={`bilingual-${tr.stale ? 'stale' : 'synced'}-dot-${seg.dotLocale}`} aria-label={tr.stale ? ct('bilingual.stale') : ct('bilingual.synced')} className={`h-1.5 w-1.5 rounded-full ${tr.stale ? 'bg-[var(--star)]' : 'bg-[var(--ink-3)]'}`} />}
            </button>
          )
        })}
      </div>
      {activeTranslation?.stale && !compact && <span data-testid="bilingual-stale-badge" className="px-1 text-[13px] leading-5 text-[var(--star)]">{ct('bilingual.stale')}</span>}
      {!readOnly && (
        <button type="button" className="weft-tool" data-testid="bilingual-ai-translate" disabled={translating} title={`${ct('bilingual.aiTranslate')} (${resolvedTargetLocale === 'zh-CN' ? '中文' : 'English'})`} onClick={() => void handleRunTranslate()}>
          {translating ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} strokeWidth={1.8} />}<span>{translating ? ct('bilingual.translating') : ct('bilingual.aiTranslate')}</span>
        </button>
      )}
      {compact
        ? <button type="button" className="weft-icon-btn" data-testid="bilingual-glossary-btn" title={ct('bilingual.glossary')} aria-label={ct('bilingual.glossary')} onClick={() => setGlossaryOpen(true)}><BookOpen size={15} strokeWidth={1.8} /></button>
        : <button type="button" className="weft-tool" data-testid="bilingual-glossary-btn" onClick={() => setGlossaryOpen(true)}><BookOpen size={14} strokeWidth={1.8} /><span>{ct('bilingual.glossary')}</span></button>}
      <GlossaryModal open={glossaryOpen} readOnly={readOnly} onClose={() => setGlossaryOpen(false)} />
    </div>
  )
}
