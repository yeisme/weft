import { useEffect, useRef, useState } from 'react'
import { Bot, Braces, Check, ChevronDown, Copy, FileText, Share2 } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'

interface HandoffExportPopoverProps {
  promptRef?: string
  templateDigest?: string
  roleName: string
  locale: string
  variables: Record<string, unknown>
  rendered?: string
  primary?: boolean
  placement?: 'top' | 'bottom'
}

function tryParseBindings(raw: unknown): unknown {
  if (typeof raw !== 'string' || !raw.trim()) return undefined
  try {
    return JSON.parse(raw) as unknown
  } catch {
    return raw
  }
}

export function HandoffExportPopover({
  promptRef,
  templateDigest,
  roleName,
  locale,
  variables,
  rendered,
  primary = false,
  placement = 'bottom',
}: HandoffExportPopoverProps) {
  const { t } = useI18n()
  const pushToast = useUIStore((s) => s.pushToast)
  const [open, setOpen] = useState(false)
  const [copiedMode, setCopiedMode] = useState<string | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', onMouseDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const copyPayload = async (mode: 'prompt' | 'json' | 'agent') => {
    if (!rendered) return
    let text = rendered
    if (mode === 'json') {
      const bindings = tryParseBindings(variables.reference_bindings_json)
      text = JSON.stringify(
        {
          schema: 'weft.handoff.v1',
          ref: promptRef,
          role: roleName,
          locale,
          template_digest: templateDigest,
          variables,
          ...(bindings !== undefined ? { reference_bindings: bindings } : {}),
          rendered,
        },
        null,
        2,
      )
    } else if (mode === 'agent') {
      const varLines = Object.entries(variables)
        .filter(([, v]) => v !== undefined && v !== '')
        .map(([k, v]) => `- \`${k}\`: ${typeof v === 'string' ? v : JSON.stringify(v)}`)
      text = [
        `## Weft Prompt Handoff`,
        promptRef ? `- **Ref**: \`${promptRef}\`` : `- **Role**: \`${roleName}.${locale}\``,
        templateDigest ? `- **Digest**: \`${templateDigest}\`` : null,
        varLines.length > 0 ? `\n### Variables\n${varLines.join('\n')}` : null,
        `\n### Compiled Prompt\n\`\`\`markdown\n${rendered}\n\`\`\``,
      ]
        .filter(Boolean)
        .join('\n')
    }

    await host.copyText(text)
    setCopiedMode(mode)
    setTimeout(() => setCopiedMode(null), 1600)
    pushToast({
      tone: 'success',
      title:
        mode === 'prompt'
          ? t('designer.handoffPrompt')
          : mode === 'json'
            ? t('designer.handoffJson')
            : t('designer.handoffAgent'),
    })
    setOpen(false)
  }

  return (
    <div ref={containerRef} className="relative">
      {primary ? (
        <button
          type="button"
          disabled={!rendered}
          onClick={() => setOpen((v) => !v)}
          data-testid="handoff-export-btn"
          className="inline-flex items-center gap-2 rounded-full bg-[var(--accent)] px-5 py-2.5 text-[13px] font-semibold text-[var(--accent-fg)] transition-all duration-150 hover:opacity-90 active:scale-95 disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
        >
          <span>{t('compose.deliverTo')}</span>
          <ChevronDown className="h-4 w-4 opacity-80" />
        </button>
      ) : (
        <Button
          size="xs"
          variant="secondary"
          disabled={!rendered}
          onClick={() => setOpen((v) => !v)}
          data-testid="handoff-export-btn"
        >
          <Share2 className="h-3 w-3" />
          {t('designer.handoff')}
          <ChevronDown className="h-2.5 w-2.5 opacity-70" />
        </Button>
      )}

      {open && (
        <div
          role="menu"
          className={`weft-glass weft-float absolute right-0 z-40 w-76 overflow-hidden rounded-2xl p-2 text-xs ${
            placement === 'top' ? 'bottom-full mb-2' : 'top-full mt-2'
          }`}
        >
          <div className="px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-muted)]">
            {t('designer.handoffTitle')}
          </div>

          <button
            type="button"
            role="menuitem"
            onClick={() => void copyPayload('prompt')}
            className="flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-[var(--bg-hover)]/75 cursor-pointer"
          >
            <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--emerald)]" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between font-medium text-[var(--text-primary)]">
                <span>{t('designer.handoffPrompt')}</span>
                {copiedMode === 'prompt' ? (
                  <Check className="h-3 w-3 text-[var(--emerald)]" />
                ) : (
                  <Copy className="h-3 w-3 opacity-50" />
                )}
              </div>
              <p className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                {t('designer.handoffPromptDesc')}
              </p>
            </div>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => void copyPayload('json')}
            className="flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-[var(--bg-hover)]/75 cursor-pointer"
          >
            <Braces className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--info)]" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between font-medium text-[var(--text-primary)]">
                <span>{t('designer.handoffJson')}</span>
                {copiedMode === 'json' ? (
                  <Check className="h-3 w-3 text-[var(--emerald)]" />
                ) : (
                  <Copy className="h-3 w-3 opacity-50" />
                )}
              </div>
              <p className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                {t('designer.handoffJsonDesc')}
              </p>
            </div>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => void copyPayload('agent')}
            className="flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-[var(--bg-hover)]/75 cursor-pointer"
          >
            <Bot className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--amber)]" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between font-medium text-[var(--text-primary)]">
                <span>{t('designer.handoffAgent')}</span>
                {copiedMode === 'agent' ? (
                  <Check className="h-3 w-3 text-[var(--emerald)]" />
                ) : (
                  <Copy className="h-3 w-3 opacity-50" />
                )}
              </div>
              <p className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                {t('designer.handoffAgentDesc')}
              </p>
            </div>
          </button>
        </div>
      )}
    </div>
  )
}
