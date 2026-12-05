import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, CheckCircle2, Copy, Eye, Loader2 } from 'lucide-react'
import { previewRender } from '../../api/endpoints/solutions'
import type { ContractViewDTO, PreviewResponse, SolutionKeyDTO } from '../../api/types.gen'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { host } from '../../host'
import { useUIStore } from '../../state/ui'
import { extractUniqueTokenNames } from './PromptEditor/model'

interface PreviewPanelProps {
  solutionKey: SolutionKeyDTO
  roleName: string
  locale: string
  promptText: string
  contract?: ContractViewDTO
}

export function PreviewPanel({
  solutionKey,
  roleName,
  locale,
  promptText,
  contract,
}: PreviewPanelProps) {
  const scopeKey = `${solutionKey.repo}/${solutionKey.package}/${solutionKey.id}/${roleName}/${locale}`
  const savedVars = useUIStore((s) => s.previewVars[scopeKey])
  const setPreviewVar = useUIStore((s) => s.setPreviewVar)
  const pushToast = useUIStore((s) => s.pushToast)

  const [result, setResult] = useState<PreviewResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  // Monotonic sequence counter + AbortController prevents out-of-order responses from overwriting newer previews.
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
    const map = new Map<string, (typeof contract extends undefined ? never : NonNullable<typeof contract>['inputs'][number])>()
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
        } else if ((spec?.type === 'integer' || spec?.type === 'number') && !Number.isNaN(Number(userVal))) {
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
    pushToast({ tone: 'success', title: 'Copied rendered prompt' })
  }

  return (
    <aside className="flex h-full min-h-0 w-80 shrink-0 flex-col border-l border-[var(--border-hairline)] bg-[var(--bg-panel)]">
      <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-3.5 py-2.5">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
          <Eye className="h-3.5 w-3.5" />
          Live Preview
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
              {result.ready ? 'Ready' : `${result.missing?.length ?? result.issues?.length ?? 0} issues`}
            </Badge>
          ) : null}
        </div>
      </div>

      {/* Test Variables Form (preserved across saves via UI store) */}
      <div className="max-h-[42%] space-y-2 overflow-y-auto border-b border-[var(--border-hairline)] p-3">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          Test Variables ({fieldNames.length})
        </div>
        {fieldNames.length === 0 ? (
          <div className="text-[11px] text-[var(--text-muted)]">No placeholders detected.</div>
        ) : (
          fieldNames.map((name) => {
            const spec = inputByName.get(name)
            const current = savedVars?.[name] ?? ''
            const isMissing = result?.missing?.includes(name)
            return (
              <div key={name} className="space-y-0.5">
                <div className="flex items-center justify-between gap-1 text-[11px]">
                  <label htmlFor={`preview-var-${name}`} className="truncate font-mono text-[var(--text-secondary)]">
                    {name}
                    {spec?.required && <span className="ml-0.5 text-[var(--amber)]">*</span>}
                  </label>
                  <span className="font-mono text-[10px] text-[var(--text-muted)]">
                    {spec?.type ?? 'undeclared'}
                  </span>
                </div>
                {spec?.type === 'enum' && spec.enum && spec.enum.length > 0 ? (
                  <select
                    id={`preview-var-${name}`}
                    value={current}
                    onChange={(e) => setPreviewVar(scopeKey, name, e.target.value)}
                    className={`w-full rounded border bg-[var(--bg-input)] px-2 py-1 font-mono text-[11px] text-[var(--text-primary)] focus:outline-none ${
                      isMissing ? 'border-[var(--amber-border)]' : 'border-[var(--border-strong)]'
                    }`}
                  >
                    <option value="">-- select --</option>
                    {spec.enum.map((opt) => (
                      <option key={String(opt)} value={String(opt)}>
                        {String(opt)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id={`preview-var-${name}`}
                    value={current}
                    onChange={(e) => setPreviewVar(scopeKey, name, e.target.value)}
                    placeholder={
                      spec?.examples?.[0]
                        ? String(spec.examples[0])
                        : spec?.default !== undefined
                          ? String(spec.default)
                          : `Enter ${name}…`
                    }
                    className={`w-full rounded border bg-[var(--bg-input)] px-2 py-1 font-mono text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none ${
                      isMissing ? 'border-[var(--amber-border)]' : 'border-[var(--border-strong)]'
                    }`}
                  />
                )}
              </div>
            )
          })
        )}
      </div>

      {/* Rendered Output + Diagnostics */}
      <div className="flex min-h-0 flex-1 flex-col p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Compiled Output (promptrepo)
          </span>
          <Button
            variant="ghost"
            size="xs"
            disabled={!result?.rendered}
            onClick={() => void handleCopyRendered()}
          >
            <Copy className="h-3 w-3" />
            Copy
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

        <pre className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5 font-mono text-[11px] leading-relaxed text-[var(--text-secondary)]">
          {result?.rendered || 'Waiting for preview render…'}
        </pre>
      </div>
    </aside>
  )
}
