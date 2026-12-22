import type { CSSProperties } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Fingerprint } from 'lucide-react'
import { getDesignSystemTokens, v3InteropQueryKeys } from '../../api/endpoints/v3Interop'
import { Badge } from '../../components/ui/Badge'
import { PartialDataNotice } from '../../components/ui/PartialDataNotice'
import { Skeleton } from '../../components/ui/Skeleton'
import { useV3InteropT } from '../../i18n/v3InteropCopy'
import { CopyButton } from '../ai/V3Primitives'
import { previewDtcgTokens } from '../ai/v3SpecimenModel'

/**
 * Design system → `tokens.json`: the read-only W3C DTCG export (`GET /design-systems/{id}/tokens`)
 * with its SHA-256 checksum, a count of tokens by `$type` and the resolved colours as a strip, then
 * the JSON itself. Keyed by revision, so a saved DESIGN.md / tokens.css re-exports.
 */
export function DtcgTokensPane({ designSystemId, revision }: { designSystemId: string; revision: number }) {
  const t = useV3InteropT()
  const tokensQuery = useQuery({
    queryKey: v3InteropQueryKeys.designTokens(designSystemId, revision),
    queryFn: ({ signal }) => getDesignSystemTokens(designSystemId, signal),
    retry: false,
  })
  const snap = tokensQuery.data
  const json = snap ? JSON.stringify(snap.tokens ?? {}, null, 2) : ''
  const summary = snap ? previewDtcgTokens(snap.tokens ?? {}) : null

  if (tokensQuery.isError) {
    return (
      <PartialDataNotice
        testId="ds-dtcg-error"
        body={t('dtcg.tokensFailed')}
        retryLabel={t('common.retry')}
        onRetry={() => void tokensQuery.refetch()}
      />
    )
  }
  if (!snap || !summary) return <Skeleton shape="block" h={220} radius={10} label={t('dtcg.tokensLoading')} />

  return (
    <div data-testid="ds-dtcg-pane" className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Badge tone="ok" title={snap.sha256}>
            <Fingerprint className="h-3 w-3" aria-hidden="true" />
            <span data-testid="ds-dtcg-sha">SHA-256 · {(snap.sha256 ?? '').slice(0, 12)}</span>
          </Badge>
          <span className="at-folio">
            v{snap.version} · {snap.theme_axes?.mode} · {snap.theme_axes?.density}
          </span>
        </div>
        <CopyButton text={json} label={t('dtcg.copyJson')} testId="ds-copy-dtcg" />
      </div>
      {summary.total > 0 && (
        <div data-testid="ds-dtcg-summary" className="at-well flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[10px] px-3 py-2">
          <span className="at-numeral text-[15px] text-[var(--ink)]">{t('dtcg.tokenSummary', { count: summary.total })}</span>
          <span className="flex flex-wrap gap-1">
            {summary.byType.map((b) => (
              <span key={b.type} className="rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-1.5 py-px font-mono text-[10px] text-[var(--ink-2)]">
                {b.type} {b.count}
              </span>
            ))}
          </span>
          {summary.colors.length > 0 && (
            <span aria-hidden="true" className="ml-auto flex">
              {summary.colors.slice(0, 12).map((s, i) => (
                <span
                  key={s.path}
                  title={`${s.path} ${s.hex}`}
                  className="v3-swatch v3-rise -ml-1 h-5 w-5 rounded-full first:ml-0"
                  style={{ backgroundColor: s.hex, '--v3-i': i } as CSSProperties}
                />
              ))}
            </span>
          )}
        </div>
      )}
      <pre
        data-testid="ds-dtcg-json"
        className="at-well max-h-[300px] overflow-auto rounded-[10px] p-3 font-mono text-[11px] leading-relaxed text-[var(--ink)]"
      >
        {json}
      </pre>
      <p className="at-caption">{t('dtcg.readOnly')}</p>
    </div>
  )
}
