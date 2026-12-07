import { useEffect, useState } from 'react'
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  Loader2,
  Monitor,
  ShieldCheck,
  Smartphone,
} from 'lucide-react'
import { WeftMarkdown } from '../../../components/markdown/WeftMarkdown'
import { host } from '../../../host'
import { useI18n } from '../../../i18n'
import { useUIStore } from '../../../state/ui'
import { isSandboxedHtmlOrSvg } from './mediaKind'

interface DocumentStageProps {
  src: string
  mime?: string
  mediaKind?: string
  title: string
  onAssetClick?: (assetId: string) => void
}

function JsonTreeNode({ label, value, depth = 0 }: { label?: string; value: unknown; depth?: number }) {
  const [open, setOpen] = useState(depth < 2)
  const isObj = value !== null && typeof value === 'object'

  if (!isObj) {
    const colorClass =
      typeof value === 'string'
        ? 'text-[var(--pal-emerald)]'
        : typeof value === 'number'
          ? 'text-[var(--pal-amber)]'
          : typeof value === 'boolean'
            ? 'text-[var(--pal-violet)]'
            : 'text-[var(--text-muted)]'
    return (
      <div className="flex items-start gap-1.5 py-0.5 font-mono text-[11px]" style={{ paddingLeft: depth * 12 }}>
        {label !== undefined && <span className="text-[var(--pal-sky)]">{label}:</span>}
        <span className={`break-all ${colorClass}`}>{JSON.stringify(value)}</span>
      </div>
    )
  }

  const entries = Array.isArray(value)
    ? value.map((item, idx) => [String(idx), item] as const)
    : Object.entries(value as Record<string, unknown>)

  return (
    <div style={{ paddingLeft: depth * 12 }} className="font-mono text-[11px]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1 py-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
      >
        {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        {label !== undefined && <span className="text-[var(--pal-sky)]">{label}:</span>}
        <span className="text-[var(--text-muted)]">
          {Array.isArray(value) ? `[${entries.length}]` : `{${entries.length}}`}
        </span>
      </button>
      {open && (
        <div>
          {entries.map(([k, v]) => (
            <JsonTreeNode key={k} label={k} value={v} depth={depth + 1} />
          ))}
        </div>
      )}
    </div>
  )
}

export function DocumentStage({
  src,
  mime,
  mediaKind,
  title,
  onAssetClick,
}: DocumentStageProps) {
  const { t } = useI18n()
  const pushToast = useUIStore((s) => s.pushToast)
  const lowerMime = (mime ?? '').toLowerCase()
  const isHtmlOrSvg = isSandboxedHtmlOrSvg(lowerMime, mediaKind)
  const isPdf = lowerMime === 'application/pdf'
  const isMarkdown = lowerMime === 'text/markdown'
  const isJson = lowerMime === 'application/json'

  const [viewport, setViewport] = useState<'desktop' | 'vertical'>('desktop')
  const [loadedState, setLoadedState] = useState<{ src: string; text: string }>({
    src: '',
    text: '',
  })
  const [copied, setCopied] = useState(false)

  const loadingText = !isHtmlOrSvg && !isPdf && loadedState.src !== src
  const textContent = loadedState.src === src ? loadedState.text : ''

  useEffect(() => {
    if (isHtmlOrSvg || isPdf) return
    let cancelled = false
    const controller = new AbortController()
    void fetch(src, { signal: controller.signal, credentials: 'same-origin' })
      .then((res) => (res.ok ? res.text() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((txt) => {
        if (!cancelled) {
          setLoadedState({ src, text: txt })
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadedState({ src, text: '' })
        }
      })
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [isHtmlOrSvg, isPdf, src])

  const handleCopyText = async () => {
    if (!textContent) return
    await host.copyText(textContent)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
    pushToast({ tone: 'success', title: t('designer.copied') })
  }

  if (isHtmlOrSvg) {
    return (
      <div
        data-testid="media-stage-interactive"
        className="flex h-full w-full flex-col bg-[var(--bg-canvas)] pt-14"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-panel)] px-4 py-2 text-[11px]">
          <span className="inline-flex items-center gap-1.5 font-medium text-[var(--emerald)]">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>{t('lightbox.sandboxBadge')}</span>
          </span>
          <div className="inline-flex items-center rounded-full bg-[var(--bg-well)] p-0.5">
            <button
              type="button"
              data-testid="interactive-viewport-desktop"
              aria-pressed={viewport === 'desktop'}
              onClick={() => setViewport('desktop')}
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-medium cursor-pointer ${
                viewport === 'desktop'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Monitor className="h-3 w-3" />
              <span>{t('lightbox.viewportDesktop')}</span>
            </button>
            <button
              type="button"
              data-testid="interactive-viewport-vertical"
              aria-pressed={viewport === 'vertical'}
              onClick={() => setViewport('vertical')}
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-medium cursor-pointer ${
                viewport === 'vertical'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Smartphone className="h-3 w-3" />
              <span>{t('lightbox.viewportVertical')}</span>
            </button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-4">
          {/* STRICT SECURITY INVARIANT: sandbox="allow-scripts" ONLY — NEVER allow-same-origin */}
          <iframe
            data-testid="sandboxed-media-iframe"
            title={title}
            src={src}
            sandbox="allow-scripts"
            style={{ width: viewport === 'vertical' ? '390px' : '100%' }}
            className="h-full min-h-[420px] rounded-2xl border border-[var(--border-strong)] bg-white shadow-xl transition-[width] duration-200"
          />
        </div>
      </div>
    )
  }

  if (isPdf) {
    return (
      <div
        data-testid="media-stage-pdf"
        className="flex h-full w-full flex-col bg-[var(--bg-canvas)] pt-14"
      >
        <div className="flex items-center justify-end border-b border-[var(--border-hairline)] bg-[var(--bg-panel)] px-4 py-2">
          <a
            href={src}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-well)] px-3 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          >
            <ExternalLink className="h-3 w-3" />
            <span>{t('lightbox.openNewTab')}</span>
          </a>
        </div>
        <iframe title={title} src={src} className="min-h-0 flex-1 w-full bg-white" />
      </div>
    )
  }

  let parsedJson: unknown = undefined
  if (isJson && textContent) {
    try {
      parsedJson = JSON.parse(textContent) as unknown
    } catch {
      parsedJson = undefined
    }
  }

  return (
    <div
      data-testid="media-stage-document"
      className="flex h-full w-full flex-col overflow-hidden bg-[var(--bg-canvas)] p-6 pt-16"
    >
      <div className="weft-card mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col overflow-hidden rounded-3xl p-5">
        <div className="mb-3 flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2.5">
          <span className="truncate font-mono text-[11px] text-[var(--text-secondary)]">
            {title} · {mime || 'text/plain'}
          </span>
          <button
            type="button"
            onClick={() => void handleCopyText()}
            className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-well)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            {copied ? <Check className="h-3 w-3 text-[var(--emerald)]" /> : <Copy className="h-3 w-3" />}
            <span>{copied ? t('designer.copied') : t('markdown.copyCode')}</span>
          </button>
        </div>

        {loadingText ? (
          <div className="flex flex-1 items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>{t('designer.loading')}</span>
          </div>
        ) : isMarkdown ? (
          <WeftMarkdown
            content={textContent}
            className="min-h-0 flex-1"
            onAssetClick={onAssetClick}
          />
        ) : isJson && parsedJson !== undefined ? (
          <div data-testid="json-tree-viewer" className="min-h-0 flex-1 overflow-auto p-1">
            <JsonTreeNode value={parsedJson} />
          </div>
        ) : (
          <pre className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-[var(--text-primary)]">
            {textContent}
          </pre>
        )}
      </div>
    </div>
  )
}
