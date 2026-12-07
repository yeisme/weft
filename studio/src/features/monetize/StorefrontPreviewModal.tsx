import { useEffect, useState } from 'react'
import {
  Check,
  Code2,
  Copy,
  Download,
  Loader2,
  Monitor,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from 'lucide-react'
import {
  downloadProjectShowcaseHtml,
  fetchProjectShowcaseHtml,
} from '../../api/endpoints/projects'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { buildGumroadXListingMarkdown } from './monetizeCopy'

interface StorefrontPreviewModalProps {
  project: CreatorProjectDTO | null
  onClose: () => void
}

export function StorefrontPreviewModal({ project, onClose }: StorefrontPreviewModalProps) {
  const { t } = useI18n()
  const pushToast = useUIStore((s) => s.pushToast)
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop')
  const [reloadTick, setReloadTick] = useState(0)
  const [copiedKey, setCopiedKey] = useState<'html' | 'listing' | null>(null)
  const [state, setState] = useState<{
    key: string
    html: string
    error: string | null
  }>({ key: '', html: '', error: null })

  const activeKey = project ? `${project.id}:${reloadTick}` : ''
  const loading = Boolean(project) && state.key !== activeKey
  const html = state.key === activeKey ? state.html : ''
  const error = state.key === activeKey ? state.error : null

  useEffect(() => {
    if (!project) return
    let cancelled = false
    const controller = new AbortController()
    const key = `${project.id}:${reloadTick}`

    void fetchProjectShowcaseHtml(project.id, controller.signal)
      .then((markup) => {
        if (!cancelled) setState({ key, html: markup, error: null })
      })
      .catch((err) => {
        if (!cancelled && !controller.signal.aborted) {
          setState({
            key,
            html: '',
            error: err instanceof Error ? err.message : String(err),
          })
        }
      })

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [project, reloadTick])

  const handleCopyHtml = async () => {
    if (!html) return
    await host.copyText(html)
    setCopiedKey('html')
    setTimeout(() => setCopiedKey(null), 1600)
    pushToast({ tone: 'success', title: t('monetize.storefrontHtmlCopied') })
  }

  const handleCopyListing = async () => {
    if (!project) return
    await host.copyText(buildGumroadXListingMarkdown(project))
    setCopiedKey('listing')
    setTimeout(() => setCopiedKey(null), 1600)
    pushToast({ tone: 'success', title: t('monetize.listingMdCopied') })
  }

  const handleDownloadHtml = async () => {
    if (!project) return
    try {
      await downloadProjectShowcaseHtml(project.id, project.slug)
      pushToast({ tone: 'success', title: t('monetize.storefrontDownloaded') })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  return (
    <Modal
      open={Boolean(project)}
      onClose={onClose}
      title={project ? `${t('monetize.storefrontPreview')} · ${project.title}` : ''}
      subtitle={project?.summary || undefined}
      widthClass="max-w-5xl"
    >
      {project && (
        <div data-testid="storefront-preview-modal" className="flex flex-col gap-3">
          {/* Controls Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[var(--line)] bg-[var(--bg-rail)] px-3 py-1.5 text-[11px]">
            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--ok)]">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>{t('lightbox.sandboxBadge')}</span>
            </span>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center rounded-[5px] border border-[var(--line)] bg-[var(--bg-surface)] p-0.5">
                <button
                  type="button"
                  data-testid="storefront-viewport-desktop"
                  aria-pressed={viewport === 'desktop'}
                  onClick={() => setViewport('desktop')}
                  className={`inline-flex items-center gap-1 rounded-[4px] px-2 py-0.5 font-medium cursor-pointer ${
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
                  data-testid="storefront-viewport-mobile"
                  aria-pressed={viewport === 'mobile'}
                  onClick={() => setViewport('mobile')}
                  className={`inline-flex items-center gap-1 rounded-[4px] px-2 py-0.5 font-medium cursor-pointer ${
                    viewport === 'mobile'
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                      : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                  }`}
                >
                  <Smartphone className="h-3 w-3" />
                  <span>{t('lightbox.viewportVertical')}</span>
                </button>
              </div>

              <Button
                size="xs"
                variant="secondary"
                data-testid="copy-storefront-html"
                disabled={!html}
                onClick={() => void handleCopyHtml()}
              >
                {copiedKey === 'html' ? (
                  <Check className="h-3 w-3 text-[var(--ok)]" />
                ) : (
                  <Code2 className="h-3 w-3" />
                )}
                <span>{t('monetize.copyStorefrontHtml')}</span>
              </Button>

              <Button
                size="xs"
                variant="secondary"
                data-testid="download-storefront-html"
                disabled={!html}
                onClick={() => void handleDownloadHtml()}
              >
                <Download className="h-3 w-3" />
                <span>{t('monetize.downloadStorefrontHtml')}</span>
              </Button>

              <Button
                size="xs"
                variant="primary"
                data-testid="copy-gumroad-x-md"
                onClick={() => void handleCopyListing()}
              >
                {copiedKey === 'listing' ? (
                  <Check className="h-3 w-3" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                <span>{t('monetize.copyListingMd')}</span>
              </Button>
            </div>
          </div>

          {/* Sandboxed Storefront Stage */}
          <div className="flex h-[64vh] min-h-[400px] items-center justify-center overflow-auto rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] p-4">
            {loading ? (
              <div className="flex items-center gap-2 text-xs text-[var(--ink-3)]">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>{t('common.loading')}</span>
              </div>
            ) : error ? (
              <div className="flex flex-col items-center gap-2 text-center text-xs">
                <div className="font-medium text-[var(--danger)]">{t('monetize.storefrontError')}</div>
                <div className="max-w-sm font-mono text-[11px] text-[var(--ink-3)]">{error}</div>
                <Button size="xs" variant="secondary" onClick={() => setReloadTick((n) => n + 1)}>
                  <RefreshCw className="h-3 w-3" />
                  <span>{t('monetize.retry')}</span>
                </Button>
              </div>
            ) : (
              <iframe
                data-testid="storefront-preview-iframe"
                title={project.title}
                srcDoc={html}
                sandbox="allow-scripts"
                style={{ width: viewport === 'mobile' ? '390px' : '100%' }}
                className="h-full rounded-[6px] border border-[var(--line-strong)] bg-white transition-[width] duration-150"
              />
            )}
          </div>
        </div>
      )}
    </Modal>
  )
}
