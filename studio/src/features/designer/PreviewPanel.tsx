import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, CheckCircle2, Copy, Eye, Loader2 } from 'lucide-react'
import { previewRender } from '../../api/endpoints/solutions'
import type {
  ContractViewDTO,
  InputSpecDTO,
  PreviewResponse,
  SolutionKeyDTO,
} from '../../api/types.gen'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { HandoffExportPopover } from './HandoffExportPopover'
import { PreviewVarsSection } from './PreviewVarsSection'
import { extractUniqueTokenNames } from './PromptEditor/model'

interface PreviewPanelProps {
  solutionKey: SolutionKeyDTO
  roleName: string
  locale: string
  promptText: string
  contract?: ContractViewDTO
  promptRef?: string
  templateDigest?: string
}

export function PreviewPanel({
  solutionKey,
  roleName,
  locale,
  promptText,
  contract,
  promptRef,
  templateDigest,
}: PreviewPanelProps) {
  const { t } = useI18n()
  const scopeKey = `${solutionKey.repo}/${solutionKey.package}/${solutionKey.id}/${roleName}/${locale}`
  const savedVars = useUIStore((s) => s.previewVars[scopeKey])
  const pushToast = useUIStore((s) => s.pushToast)

  const [result, setResult] = useState<PreviewResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const seqRef = useRef(0)

  const fieldNames = useMemo(() => {
    const ordered = new Set<string>()
    for (const inp of contract?.inputs ?? []) {
      ordered.add(inp.name)
    }
    for (const tok of extractUniqueTokenNames(promptText)) {
      ordered.add(tok)
    }
    return Array.from(ordered)
  }, [contract?.inputs, promptText])

  const inputByName = useMemo(() => {
    const map = new Map<string, InputSpecDTO>()
    for (const inp of contract?.inputs ?? []) {
      map.set(inp.name, inp)
    }
    return map
  }, [contract])

  const effectiveVars = useMemo(() => {
    const out: Record<string, unknown> = {}
    for (const name of fieldNames) {
      const userVal = savedVars?.[name]
      if (userVal !== undefined && userVal !== '') {
        const spec = inputByName.get(name)
        if (spec?.type === 'boolean') {
          out[name] = userVal === 'true'
        } else if (
          (spec?.type === 'integer' || spec?.type === 'number') &&
          !Number.isNaN(Number(userVal))
        ) {
          out[name] = Number(userVal)
        } else {
          out[name] = userVal
        }
      }
    }
    return out
  }, [fieldNames, inputByName, savedVars])

  useEffect(() => {
    const seq = ++seqRef.current
    const controller = new AbortController()
    const timer = setTimeout(() => {
      setLoading(true)
      setError('')
      void previewRender(
        solutionKey.repo,
        {
          package: solutionKey.package,
          solution_id: solutionKey.id,
          role: roleName,
          locale,
          prompt_override: promptText,
          variables: effectiveVars,
        },
        controller.signal,
      )
        .then((res) => {
          if (seq !== seqRef.current) return
          setResult(res)
          setLoading(false)
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted || seq !== seqRef.current) return
          setError(err instanceof Error ? err.message : String(err))
          setLoading(false)
        })
    }, 220)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [
    effectiveVars,
    locale,
    promptText,
    roleName,
    solutionKey.id,
    solutionKey.package,
    solutionKey.repo,
  ])

  const handleCopyRendered = async () => {
    if (!result?.rendered) return
    await host.copyText(result.rendered)
    pushToast({ tone: 'success', title: t('designer.copied') })
  }

  return (
    <aside className="flex h-full min-h-0 w-full flex-col bg-[var(--bg-panel)]">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-3.5 py-2">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
          <Eye className="h-3.5 w-3.5" />
          {t('designer.livePreview')}
        </span>
        <div className="flex items-center gap-1.5">
          {loading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--text-muted)]" />
          ) : result ? (
            <Badge tone={result.ready ? 'emerald' : 'amber'}>
              {result.ready ? (
                <CheckCircle2 className="h-3 w-3" />
              ) : (
                <AlertCircle className="h-3 w-3" />
              )}
              {result.ready
                ? t('designer.ready')
                : t('designer.issuesCount', {
                    count: result.missing?.length ?? result.issues?.length ?? 0,
                  })}
            </Badge>
          ) : null}

          <HandoffExportPopover
            promptRef={promptRef}
            templateDigest={templateDigest}
            roleName={roleName}
            locale={locale}
            variables={effectiveVars}
            rendered={result?.rendered}
          />
        </div>
      </div>

      <PreviewVarsSection
        scopeKey={scopeKey}
        fieldNames={fieldNames}
        inputByName={inputByName}
        missingFields={result?.missing}
      />

      <div className="flex min-h-0 flex-1 flex-col p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            {t('designer.compiledOutput')}
          </span>
          <Button
            variant="ghost"
            size="xs"
            disabled={!result?.rendered}
            onClick={() => void handleCopyRendered()}
          >
            <Copy className="h-3 w-3" />
            {t('compose.copyPrompt')}
          </Button>
        </div>

        {error && (
          <div className="mb-2 rounded border border-[var(--danger-border)] bg-[var(--danger-bg)] p-2 text-[11px] text-[var(--danger)]">
            {error}
          </div>
        )}

        {result?.issues && result.issues.length > 0 && (
          <div className="mb-2 space-y-1">
            {result.issues.map((issue, idx) => (
              <div
                key={`${issue.code}-${idx}`}
                className="rounded border border-[var(--amber-border)] bg-[var(--amber-bg)] px-2 py-1 text-[11px] text-[var(--amber)]"
              >
                <span className="font-mono font-semibold">{issue.field || issue.code}: </span>
                {issue.message}
              </div>
            ))}
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-auto rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
          <WeftMarkdown
            content={result?.rendered || ''}
            emptyText={t('designer.waitingPreview')}
            compact
            showToolbar
          />
        </div>
      </div>
    </aside>
  )
}
