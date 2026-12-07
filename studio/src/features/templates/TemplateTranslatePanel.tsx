import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, GitFork, Languages, Loader2, Sparkles } from 'lucide-react'
import { listAgentProviders } from '../../api/endpoints/agents'
import { applySolutionTranslation, translateSolution } from '../../api/endpoints/solutions'
import type { SolutionDetailDTO, TemplateTranslateResponse } from '../../api/types.gen'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { CustomSelect, type CustomSelectOption } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'

interface TemplateTranslatePanelProps {
  detail: SolutionDetailDTO
  roleName: string
  sourceLocale: string
  writeDisabled: boolean
  onRequestFork?: () => void
}

const TARGET_LOCALE_OPTIONS: CustomSelectOption[] = [
  { value: 'zh-CN', label: '简体中文 (zh-CN)' },
  { value: 'en', label: 'English (en)' },
  { value: 'ja', label: '日本語 (ja)' },
  { value: 'ko', label: '한국어 (ko)' },
]

export function TemplateTranslatePanel({
  detail,
  roleName,
  sourceLocale,
  writeDisabled,
  onRequestFork,
}: TemplateTranslatePanelProps) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)

  const [targetLocale, setTargetLocale] = useState(sourceLocale === 'zh-CN' ? 'en' : 'zh-CN')
  const [providerId, setProviderId] = useState('')
  const [translating, setTranslating] = useState(false)
  const [applying, setApplying] = useState(false)
  const [result, setResult] = useState<TemplateTranslateResponse | null>(null)
  const [editedBody, setEditedBody] = useState('')
  const [error, setError] = useState('')
  const [needsFork, setNeedsFork] = useState(false)

  const providersQuery = useQuery({
    queryKey: queryKeys.agentProviders,
    queryFn: ({ signal }) => listAgentProviders(signal),
    staleTime: 30_000,
  })

  const providerOptions = useMemo<CustomSelectOption[]>(() => {
    const items = providersQuery.data?.items ?? []
    return [
      { value: '', label: t('agent.providerDefaultOpt') },
      ...items.map((p) => ({ value: p.id, label: p.name, badge: p.default_model })),
    ]
  }, [providersQuery.data?.items, t])

  const handleTranslate = async () => {
    if (translating) return
    setTranslating(true)
    setError('')
    setNeedsFork(false)
    try {
      const res = await translateSolution(detail.key.repo, detail.key.package, detail.key.id, {
        role: roleName,
        source_locale: sourceLocale,
        target_locale: targetLocale,
        provider_id: providerId || undefined,
      })
      setResult(res)
      setEditedBody(res.translated_body)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setTranslating(false)
    }
  }

  const handleApply = async () => {
    if (!result || applying || writeDisabled) return
    setApplying(true)
    setError('')
    setNeedsFork(false)
    try {
      await applySolutionTranslation(detail.key.repo, detail.key.package, detail.key.id, {
        role: roleName,
        target_locale: result.target_locale,
        translated_body: editedBody,
        translated_title: result.translated_title,
        translated_summary: result.translated_summary,
        expected_revision: detail.revision?.value,
      })
      void qc.invalidateQueries({
        queryKey: queryKeys.solution(detail.key.repo, detail.key.package, detail.key.id),
      })
      void qc.invalidateQueries({
        queryKey: queryKeys.filesForSolution(detail.key.repo, detail.key.package, detail.key.id),
      })
      pushToast({ tone: 'success', title: t('translate.appliedToast') })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setError(msg)
      if (/read.?only|fork|METADATA_FILE_READONLY/i.test(msg)) {
        setNeedsFork(true)
      }
    } finally {
      setApplying(false)
    }
  }

  const missingCount = result?.placeholders_missing?.length ?? 0

  return (
    <div data-testid="template-translate-panel" className="space-y-4 text-xs">
      <div className="rounded-2xl bg-[var(--bg-well)] p-3.5">
        <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
          <Languages className="h-4 w-4 text-[var(--pal-sky)]" />
          <span>{t('translate.title')}</span>
        </div>
        <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-secondary)]">
          {t('translate.subtitle')}
        </p>

        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <CustomSelect
            variant="well"
            value={targetLocale}
            options={TARGET_LOCALE_OPTIONS}
            ariaLabel={t('translate.targetLocale')}
            onChange={setTargetLocale}
            className="w-full"
          />
          <CustomSelect
            variant="well"
            value={providerId}
            options={providerOptions}
            ariaLabel={t('agent.providerBindLabel')}
            onChange={setProviderId}
            className="w-full"
          />
        </div>

        <Button
          variant="primary"
          size="sm"
          className="mt-3 w-full justify-center"
          data-testid="translate-run-btn"
          disabled={translating}
          onClick={() => void handleTranslate()}
        >
          {translating ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          <span>{translating ? t('translate.running') : t('translate.runBtn')}</span>
        </Button>
      </div>

      {error && (
        <div className="space-y-2 rounded-2xl bg-[var(--danger-bg)] p-3 text-[11px] text-[var(--danger)]">
          <div>{error}</div>
          {needsFork && onRequestFork && (
            <Button variant="secondary" size="xs" onClick={onRequestFork}>
              <GitFork className="h-3 w-3" />
              <span>{t('translate.forkFirstBtn')}</span>
            </Button>
          )}
        </div>
      )}

      {result && (
        <div data-testid="translate-result-box" className="space-y-3">
          {/* Fidelity & Mode Header */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Badge tone={result.mode === 'live_llm' ? 'emerald' : 'amber'}>
              {result.mode === 'live_llm' ? t('translate.modeLive') : t('translate.modeOffline')}
            </Badge>
            <Badge tone={result.fidelity_ok && missingCount === 0 ? 'emerald' : 'danger'}>
              {result.fidelity_ok && missingCount === 0 ? (
                <CheckCircle2 className="h-3 w-3" />
              ) : (
                <AlertTriangle className="h-3 w-3" />
              )}
              {result.fidelity_ok && missingCount === 0
                ? t('translate.fidelityPass', {
                    preserved: result.placeholders_preserved.length,
                    total: result.placeholders_source.length,
                  })
                : t('translate.fidelityFail', { missing: missingCount })}
            </Badge>
          </div>

          {/* Placeholder Fidelity Pills */}
          {(result.placeholders_preserved.length > 0 || missingCount > 0) && (
            <div className="flex flex-wrap gap-1">
              {result.placeholders_preserved.map((ph) => (
                <Badge key={`ok-${ph}`} tone="emerald" className="font-mono text-[10px]">
                  {ph}
                </Badge>
              ))}
              {result.placeholders_missing.map((ph) => (
                <Badge key={`miss-${ph}`} tone="danger" className="font-mono text-[10px]">
                  - {ph}
                </Badge>
              ))}
              {result.placeholders_extra.map((ph) => (
                <Badge key={`extra-${ph}`} tone="amber" className="font-mono text-[10px]">
                  + {ph}
                </Badge>
              ))}
            </div>
          )}

          {/* Side-by-side Diff */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="space-y-1">
              <div className="text-[10px] font-medium text-[var(--text-muted)]">
                {t('translate.sourceCol', { locale: result.source_locale })}
              </div>
              <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 font-mono text-[11px] leading-relaxed text-[var(--text-secondary)]">
                {result.source_body}
              </pre>
            </div>
            <div className="space-y-1">
              <div className="text-[10px] font-medium text-[var(--text-muted)]">
                {t('translate.targetCol', { locale: result.target_locale })}
              </div>
              <textarea
                rows={10}
                value={editedBody}
                onChange={(e) => setEditedBody(e.target.value)}
                className="weft-well max-h-56 w-full resize-y rounded-2xl p-3 font-mono text-[11px] leading-relaxed"
              />
            </div>
          </div>

          {/* Apply / Fork Actions */}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {onRequestFork && (
              <Button variant="secondary" size="xs" onClick={onRequestFork}>
                <GitFork className="h-3 w-3" />
                <span>{t('templates.forkLocal')}</span>
              </Button>
            )}
            <Button
              variant="primary"
              size="sm"
              data-testid="translate-apply-btn"
              disabled={writeDisabled || applying || missingCount > 0}
              onClick={() => void handleApply()}
            >
              {applying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
              <span>{applying ? t('translate.applying') : t('translate.applyBtn')}</span>
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
