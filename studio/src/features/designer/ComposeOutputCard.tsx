import { useMemo, useState } from 'react'
import { BookmarkPlus, Check, Copy, Loader2 } from 'lucide-react'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { HandoffExportPopover } from './HandoffExportPopover'
import { estimateTokens, parseProseBlocks } from './composeHelpers'

interface ComposeOutputCardProps {
  compiledText: string
  missingCount: number
  loading: boolean
  promptRef: string
  templateDigest?: string
  roleName: string
  templateLocale: string
  variables: Record<string, unknown>
  substitutedValues: readonly string[]
  boundAssetIds: readonly string[]
  boundTraitLabels: readonly string[]
  onSaveSnapshot: () => void
}

export function ComposeOutputCard({
  compiledText,
  missingCount,
  loading,
  promptRef,
  templateDigest,
  roleName,
  templateLocale,
  variables,
  substitutedValues,
  boundAssetIds,
  boundTraitLabels,
  onSaveSnapshot,
}: ComposeOutputCardProps) {
  const { t } = useI18n()
  const pushToast = useUIStore((s) => s.pushToast)
  const [viewMode, setViewMode] = useState<'prose' | 'payload'>('prose')
  const [copiedPrompt, setCopiedPrompt] = useState(false)

  const tokenCount = useMemo(() => estimateTokens(compiledText), [compiledText])
  const blocks = useMemo(
    () => parseProseBlocks(compiledText, substitutedValues),
    [compiledText, substitutedValues],
  )

  const payloadJson = useMemo(() => {
    let parsedBindings: unknown
    const rawBindings = variables.reference_bindings_json
    if (typeof rawBindings === 'string' && rawBindings.trim()) {
      try {
        parsedBindings = JSON.parse(rawBindings) as unknown
      } catch {
        parsedBindings = rawBindings
      }
    }
    const cleanVars: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(variables)) {
      if (k !== 'reference_bindings_json') cleanVars[k] = v
    }
    return JSON.stringify(
      {
        schema: 'weft.handoff.v1',
        ref: promptRef,
        template_digest: templateDigest,
        role: roleName,
        locale: templateLocale,
        variables: cleanVars,
        ...(parsedBindings !== undefined ? { reference_bindings: parsedBindings } : {}),
        compiled_prompt: compiledText,
      },
      null,
      2,
    )
  }, [compiledText, promptRef, roleName, templateDigest, templateLocale, variables])

  const handleCopyPrompt = async () => {
    if (!compiledText) return
    await host.copyText(compiledText)
    setCopiedPrompt(true)
    setTimeout(() => setCopiedPrompt(false), 1600)
    pushToast({ tone: 'success', title: t('designer.copied') })
  }

  return (
    <div
      data-testid="compose-output-card"
      className="weft-card flex min-h-[600px] flex-col justify-between rounded-3xl p-6 sm:p-7"
    >
      <div className="space-y-6">
        {/* Card Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--text-muted)]" />
            ) : (
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  missingCount === 0 ? 'bg-[var(--emerald)]' : 'bg-[var(--amber)]'
                }`}
              />
            )}
            <span className="tabular-nums">
              {missingCount === 0
                ? t('compose.compiledReady', { tokens: tokenCount })
                : t('compose.missingVars', { count: missingCount })}
            </span>
          </div>

          <div className="inline-flex items-center rounded-full bg-[var(--bg-canvas)] p-0.5 text-[11px]">
            <button
              type="button"
              data-testid="compose-tab-prose"
              onClick={() => setViewMode('prose')}
              className={`rounded-full px-3 py-1 font-medium transition-colors cursor-pointer ${
                viewMode === 'prose'
                  ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t('compose.tabProse')}
            </button>
            <button
              type="button"
              data-testid="compose-tab-payload"
              onClick={() => setViewMode('payload')}
              className={`rounded-full px-3 py-1 font-medium transition-colors cursor-pointer ${
                viewMode === 'payload'
                  ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t('compose.tabPayload')}
            </button>
          </div>
        </div>

        {/* Compact Reference Filmstrip when Subject Kit is bound */}
        {boundAssetIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-4 rounded-2xl bg-[var(--bg-canvas)]/70 p-3">
            <div className="flex shrink-0 items-center -space-x-2">
              {boundAssetIds.slice(0, 4).map((assetId) => (
                <img
                  key={assetId}
                  src={resolveAssetMediaUrl(assetId, 'thumb256')}
                  alt={assetId}
                  className="h-10 w-10 rounded-lg object-cover ring-2 ring-[var(--bg-panel)]"
                />
              ))}
            </div>
            {boundTraitLabels.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {boundTraitLabels.map((label) => (
                  <span
                    key={label}
                    className="rounded-full bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]"
                  >
                    {label}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Prose vs Payload Content */}
        {viewMode === 'prose' ? (
          <div data-testid="compose-prose-view" className="space-y-5 pt-1">
            {blocks.length === 0 ? (
              <p className="text-sm leading-relaxed text-[var(--text-muted)]">
                {t('compose.emptyPromptHint')}
              </p>
            ) : (
              blocks.map((block, bIdx) => (
                <div key={bIdx} className="space-y-1.5">
                  {block.heading && (
                    <h3 className="text-[11px] font-medium tracking-wider text-[var(--text-muted)]">
                      {block.heading}
                    </h3>
                  )}
                  {block.paragraphs.map((segs, pIdx) => (
                    <p
                      key={pIdx}
                      className="whitespace-pre-wrap text-[15px] leading-[1.75] text-[var(--text-primary)]/95"
                    >
                      {segs.map((seg, sIdx) =>
                        seg.highlighted ? (
                          <span key={sIdx} className="weft-var-chip mx-0.5">
                            {seg.text}
                          </span>
                        ) : (
                          <span key={sIdx}>{seg.text}</span>
                        ),
                      )}
                    </p>
                  ))}
                </div>
              ))
            )}
          </div>
        ) : (
          <div data-testid="compose-payload-view" className="space-y-2 pt-1">
            <div className="text-[11px] font-mono text-[var(--text-muted)]">
              {t('compose.payloadHeader')}
            </div>
            <pre className="max-h-[460px] overflow-auto rounded-2xl bg-[var(--bg-canvas)]/80 p-4 font-mono text-xs leading-relaxed text-[var(--text-secondary)]">
              {payloadJson}
            </pre>
          </div>
        )}
      </div>

      {/* Card Footer */}
      <div className="mt-8 flex flex-wrap items-center justify-between gap-3 pt-4">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!compiledText}
            onClick={() => void handleCopyPrompt()}
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-elevated)] px-4 py-2 text-xs font-medium text-[var(--text-primary)] transition-all hover:bg-[var(--bg-hover)] active:scale-95 disabled:opacity-40 cursor-pointer"
          >
            {copiedPrompt ? (
              <Check className="h-3.5 w-3.5 text-[var(--emerald)]" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            <span>{copiedPrompt ? t('designer.copied') : t('compose.copyPrompt')}</span>
          </button>

          <button
            type="button"
            onClick={onSaveSnapshot}
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-elevated)] px-4 py-2 text-xs font-medium text-[var(--text-primary)] transition-all hover:bg-[var(--bg-hover)] active:scale-95 cursor-pointer"
          >
            <BookmarkPlus className="h-3.5 w-3.5" />
            <span>{t('compose.saveSnapshot')}</span>
          </button>
        </div>

        <HandoffExportPopover
          primary
          placement="top"
          promptRef={promptRef}
          templateDigest={templateDigest}
          roleName={roleName}
          locale={templateLocale}
          variables={variables}
          rendered={compiledText}
        />
      </div>
    </div>
  )
}
