import { useEffect, useState } from 'react'
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  Monitor,
  ShieldCheck,
  Smartphone,
} from 'lucide-react'
import { WeftMarkdown } from '../../../components/markdown/WeftMarkdown'
import { PreviewLoadingOrbit } from '../../../components/ui/HoverDwellPreview'
import { host } from '../../../host'
import { useI18n } from '../../../i18n'
import { useUIStore } from '../../../state/ui'
import { isSandboxedHtmlOrSvg } from './mediaKind'
import { PaperReaderStage } from '../PaperReaderStage'

const IFRAME_STALL_MS = 6000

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
        ? 'text-[var(--ok)]'
        : typeof value === 'number'
          ? 'text-[var(--star)]'
          : typeof value === 'boolean'
            ? 'text-[var(--signal)]'
            : 'text-[var(--ink-3)]'
    return (
      <div className="flex items-start gap-1.5 py-0.5 font-mono text-[11px]" style={{ paddingLeft: depth * 12 }}>
        {label !== undefined && <span className="text-[var(--signal)]">{label}:</span>}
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
        className="inline-flex items-center gap-1 py-0.5 text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer"
      >
        {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        {label !== undefined && <span className="text-[var(--signal)]">{label}:</span>}
        <span className="text-[var(--ink-3)]">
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

export function DocumentStage({ src, mime, mediaKind, title, onAssetClick }: DocumentStageProps) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const pushToast = useUIStore((s) => s.pushToast)
  const lowerMime = (mime ?? '').toLowerCase()
  const isHtmlOrSvg = isSandboxedHtmlOrSvg(lowerMime, mediaKind)
  const isPdf = lowerMime === 'application/pdf'
  const isMarkdown = lowerMime === 'text/markdown'
  const isJson = lowerMime === 'application/json'

  const [viewport, setViewport] = useState<'desktop' | 'vertical'>('desktop')
  const [loadedState, setLoadedState] = useState<{ src: string; text: string }>({ src: '', text: '' })
  const [loadedIframeSrc, setLoadedIframeSrc] = useState<string | null>(null)
  const [stalledIframeSrc, setStalledIframeSrc] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const loadingText = !isHtmlOrSvg && !isPdf && loadedState.src !== src
  const textContent = loadedState.src === src ? loadedState.text : ''
  const iframeLoading = (isHtmlOrSvg || isPdf) && loadedIframeSrc !== src
  const iframeStalled = iframeLoading && stalledIframeSrc === src

  useEffect(() => {
    if (!iframeLoading) return
    const id = setTimeout(() => setStalledIframeSrc(src), IFRAME_STALL_MS)
    return () => clearTimeout(id)
  }, [iframeLoading, src])

  useEffect(() => {
    if (isHtmlOrSvg || isPdf) return
    let cancelled = false
    const controller = new AbortController()
    void fetch(src, { signal: controller.signal, credentials: 'same-origin' })
      .then((res) => (res.ok ? res.text() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((txt) => {
        if (!cancelled) setLoadedState({ src, text: txt })
      })
      .catch(() => {
        if (!cancelled) setLoadedState({ src, text: '' })
      })
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [isHtmlOrSvg, isPdf, src])

  const handleCopyText = async () => {
    if (!textContent) return
    try {
      await host.copyText(textContent)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
      pushToast({ tone: 'success', title: t('common.copied') })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  if (isHtmlOrSvg) {
    return (
      <div
        data-testid="media-stage-interactive"
        className="flex h-full w-full flex-col bg-[var(--bg-canvas)] pb-[var(--lightbox-bottom-clear,0px)] pt-12"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-y border-[var(--line)] bg-[var(--bg-rail)] px-4 py-1.5 text-[11px]">
          <span className="inline-flex items-center gap-1.5 font-medium text-[var(--ok)]">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>{t('lightbox.sandboxBadge')}</span>
          </span>
          <div className="inline-flex items-center rounded-[5px] border border-[var(--line)] bg-[var(--bg-surface)] p-0.5">
            <button
              type="button"
              data-testid="interactive-viewport-desktop"
              aria-pressed={viewport === 'desktop'}
              onClick={() => setViewport('desktop')}
              className={`inline-flex items-center gap-1 rounded-[4px] px-2.5 py-0.5 font-medium cursor-pointer ${
                viewport === 'desktop'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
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
              className={`inline-flex items-center gap-1 rounded-[4px] px-2.5 py-0.5 font-medium cursor-pointer ${
                viewport === 'vertical'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
              }`}
            >
              <Smartphone className="h-3 w-3" />
              <span>{t('lightbox.viewportVertical')}</span>
            </button>
          </div>
        </div>

        <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-auto p-4">
          {iframeLoading && (
            <div
              data-testid="document-stage-iframe-loader"
              className="absolute inset-4 z-10 flex flex-col items-center justify-center gap-3 rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)]/92 backdrop-blur-xs"
            >
              <PreviewLoadingOrbit compact label={zh ? '加载交互预览…' : 'Loading interactive preview…'} />
              {iframeStalled && (
                <div
                  data-testid="document-stage-stall-banner"
                  className="flex items-center gap-2 rounded-full border border-[var(--line-strong)] bg-[var(--bg-well)] px-3 py-1 text-[11px] text-[var(--ink-2)]"
                >
                  <span>{zh ? '加载时间较长，可继续等待或新标签页打开' : 'Taking longer than expected to load'}</span>
                  <a
                    href={src}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-[var(--signal)] hover:underline"
                  >
                    <ExternalLink className="h-3 w-3" />
                    <span>{t('lightbox.openNewTab')}</span>
                  </a>
                </div>
              )}
            </div>
          )}
          <iframe
            data-testid="sandboxed-media-iframe"
            title={title}
            src={src}
            sandbox="allow-scripts"
            onLoad={() => setLoadedIframeSrc(src)}
            style={{ width: viewport === 'vertical' ? '390px' : '100%' }}
            className="h-full min-h-[420px] rounded-[6px] border border-[var(--line-strong)] bg-white"
          />
        </div>
      </div>
    )
  }

  if (isPdf) {
    return (
      <div data-testid="media-stage-pdf" className="flex h-full w-full flex-col bg-[var(--bg-canvas)] pb-[var(--lightbox-bottom-clear,0px)] pt-12">
        <div className="flex items-center justify-end border-y border-[var(--line)] bg-[var(--bg-rail)] px-4 py-1.5">
          <a
            href={src}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-[5px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink)] hover:bg-[var(--bg-hover)]"
          >
            <ExternalLink className="h-3 w-3" />
            <span>{t('lightbox.openNewTab')}</span>
          </a>
        </div>
        <div className="relative min-h-0 flex-1 w-full">
          {iframeLoading && (
            <div
              data-testid="document-stage-iframe-loader"
              className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[var(--bg-surface)]/92 backdrop-blur-xs"
            >
              <PreviewLoadingOrbit compact label={zh ? '加载 PDF 预览…' : 'Loading PDF preview…'} />
              {iframeStalled && (
                <div
                  data-testid="document-stage-stall-banner"
                  className="flex items-center gap-2 rounded-full border border-[var(--line-strong)] bg-[var(--bg-well)] px-3 py-1 text-[11px] text-[var(--ink-2)]"
                >
                  <span>{zh ? 'PDF 渲染较慢，可在新标签页打开' : 'PDF is taking longer than expected'}</span>
                  <a
                    href={src}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-[var(--signal)] hover:underline"
                  >
                    <ExternalLink className="h-3 w-3" />
                    <span>{t('lightbox.openNewTab')}</span>
                  </a>
                </div>
              )}
            </div>
          )}
          <iframe
            title={title}
            src={src}
            onLoad={() => setLoadedIframeSrc(src)}
            className="h-full w-full bg-white"
          />
        </div>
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

  if (isMarkdown) {
    return (
      <div data-testid="media-stage-document" className="h-full w-full overflow-hidden pb-[var(--lightbox-bottom-clear,0px)]">
        {loadingText ? (
          <div className="flex h-full items-center justify-center bg-[var(--bg-canvas)]">
            <PreviewLoadingOrbit compact label={t('common.loading')} />
          </div>
        ) : (
          <PaperReaderStage key={src} content={textContent} title={title} onAssetClick={onAssetClick} />
        )}
      </div>
    )
  }

  return (
    <div
      data-testid="media-stage-document"
      className="flex h-full w-full flex-col overflow-hidden bg-[var(--bg-canvas)] px-6 pb-[max(1.5rem,var(--lightbox-bottom-clear,0px))] pt-14"
    >
      <div className="mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col overflow-hidden rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] p-5">
        <div className="mb-3 flex items-center justify-between gap-2 border-b border-[var(--line)] pb-2.5">
          <span className="truncate font-mono text-[11px] text-[var(--ink-2)]">
            {title} · {mime || 'text/plain'}
          </span>
          <button
            type="button"
            onClick={() => void handleCopyText()}
            className="inline-flex items-center gap-1 rounded-[5px] border border-[var(--line)] bg-[var(--bg-rail)] px-2 py-0.5 text-[11px] text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer"
          >
            {copied ? <Check className="h-3 w-3 text-[var(--ok)]" /> : <Copy className="h-3 w-3" />}
            <span>{copied ? t('common.copied') : t('markdown.copyCode')}</span>
          </button>
        </div>

        {loadingText ? (
          <div className="flex flex-1 items-center justify-center">
            <PreviewLoadingOrbit compact label={t('common.loading')} />
          </div>
        ) : isMarkdown ? (
          <WeftMarkdown content={textContent} className="min-h-0 flex-1" onAssetClick={onAssetClick} />
        ) : isJson && parsedJson !== undefined ? (
          <div data-testid="json-tree-viewer" className="min-h-0 flex-1 overflow-auto p-1">
            <JsonTreeNode value={parsedJson} />
          </div>
        ) : (
          <pre className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-[var(--ink)]">
            {textContent}
          </pre>
        )}
      </div>
    </div>
  )
}
