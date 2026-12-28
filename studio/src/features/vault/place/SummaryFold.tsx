import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Sparkles } from 'lucide-react'
import { listTranslations, translationQueryKeys } from '../../../api/endpoints/translate'
import type { AssetDTO } from '../../../api/types.gen'
import { AssetTranslationFields } from '../../../components/translation/AssetTranslationFields'
import { BilingualBar, type BilingualViewMode } from '../../../components/translation/BilingualBar'
import { useI18n } from '../../../i18n'
import { Fold } from './Fold'

interface SummaryFoldProps {
  asset: AssetDTO
  draft: string
  readOnly: boolean
  busy: boolean
  onDraft: (text: string) => void
  onCommit: (text: string) => void
  onSummarize: () => void
}

/** One or two sentences about it, in both languages. */
export function SummaryFold({ asset, draft, readOnly, busy, onDraft, onCommit, onSummarize }: SummaryFoldProps) {
  const { t, locale } = useI18n()
  const [view, setView] = useState<BilingualViewMode>('original')
  const query = useQuery({
    queryKey: translationQueryKeys.entity('asset', asset.id),
    queryFn: ({ signal }) => listTranslations('asset', asset.id, signal),
    retry: false,
    staleTime: 20_000,
  })
  const translations = useMemo(() => query.data?.items ?? [], [query.data?.items])
  const target = view === 'zh-CN' || view === 'en' ? view : null
  return (
    <Fold id="summary" title={locale === 'zh-CN' ? '摘要与双语' : 'Summary and translation'} open={Boolean(asset.summary)}>
      {query.isError && (
        <p data-testid="asset-inspector-translations-error" role="status" className="weft-panel-none">
          {t('inspector.translationsUnavailable')} <button type="button" data-testid="asset-inspector-translations-retry" onClick={() => void query.refetch()}>{t('inspector.retryTranslations')}</button>
        </p>
      )}
      <BilingualBar entityType="asset" entityId={asset.id} activeView={view} onChangeView={setView} translations={translations} readOnly={readOnly} compact allowBilingualSplit={false} />
      {target ? (
        <AssetTranslationFields assetId={asset.id} targetLocale={target} translation={translations.find((item) => item.locale === target)} readOnly={readOnly} />
      ) : (
        <>
          <textarea rows={3} disabled={readOnly} value={draft} aria-label={t('inspector.summary')} placeholder={t('inspector.summaryPlaceholder')} className="weft-panel-field" onChange={(e) => onDraft(e.target.value)} onBlur={() => onCommit(draft)} />
          {!readOnly && <button type="button" className="weft-tool" disabled={busy} onClick={onSummarize}><Sparkles size={14} strokeWidth={1.8} aria-hidden="true" />{t('inspector.summarize')}</button>}
        </>
      )}
    </Fold>
  )
}
