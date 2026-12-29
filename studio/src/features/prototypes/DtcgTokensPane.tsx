import { useQuery } from '@tanstack/react-query'
import { getDesignSystemTokens, v3InteropQueryKeys } from '../../api/endpoints/v3Interop'
import { PartialDataNotice } from '../../components/ui/PartialDataNotice'
import { Skeleton } from '../../components/ui/Skeleton'
import { useV3InteropT } from '../../i18n/v3InteropCopy'
import { CopyButton } from '../ai/V3Primitives'
import { previewDtcgTokens } from '../ai/v3SpecimenModel'

/** The system as a W3C `tokens.json`, to read and to copy. It is made again for every revision. */
export function DtcgTokensPane({ designSystemId, revision }: { designSystemId: string; revision: number }) {
  const t = useV3InteropT()
  const query = useQuery({ queryKey: v3InteropQueryKeys.designTokens(designSystemId, revision), queryFn: ({ signal }) => getDesignSystemTokens(designSystemId, signal), retry: false })
  const snap = query.data
  if (query.isError) return <PartialDataNotice testId="ds-dtcg-error" body={t('dtcg.tokensFailed')} retryLabel={t('common.retry')} onRetry={() => void query.refetch()} />
  if (!snap) return <Skeleton shape="block" h={220} radius={6} label={t('dtcg.tokensLoading')} />
  const json = JSON.stringify(snap.tokens ?? {}, null, 2)
  const summary = previewDtcgTokens(snap.tokens ?? {})
  return (
    <div data-testid="ds-dtcg-pane">
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] leading-[18px] text-[var(--ink-3)] tabular-nums">
        {summary.total > 0 && <span data-testid="ds-dtcg-summary">{t('dtcg.tokenSummary', { count: summary.total })} · {summary.byType.map((b) => `${b.type} ${b.count}`).join(' · ')}</span>}
        <span data-testid="ds-dtcg-sha" title={snap.sha256}>SHA-256 · {(snap.sha256 ?? '').slice(0, 12)}</span>
        <span className="ml-auto"><CopyButton text={json} label={t('dtcg.copyJson')} testId="ds-copy-dtcg" /></span>
      </div>
      <pre data-testid="ds-dtcg-json" className="weft-filetext" tabIndex={0}>{json}</pre>
    </div>
  )
}
