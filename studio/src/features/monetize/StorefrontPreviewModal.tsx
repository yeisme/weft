import { useEffect, useState } from 'react'
import {
  Check,
  Code2,
  Copy,
  Download,
  Globe,
  Loader2,
  Monitor,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from 'lucide-react'
import {
  downloadProjectShowcaseHtml,
  fetchProjectShowcaseHtml,
  type ShowcaseLocale,
} from '../../api/endpoints/projects'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'
import { useUIStore } from '../../state/ui'
import { buildGumroadXListingMarkdown } from './monetizeCopy'
import { BrandingControlsCard } from './BrandingControlsCard'

interface StorefrontPreviewModalProps {
  project: CreatorProjectDTO | null
  initialLocale?: ShowcaseLocale
  onClose: () => void
}

export function StorefrontPreviewModal({
  project,
  initialLocale,
  onClose,
}: StorefrontPreviewModalProps) {
  const { locale, t } = useI18n()
  const { ct } = useCraftT()
  const pushToast = useUIStore((s) => s.pushToast)

  const defaultLoc: ShowcaseLocale = initialLocale ?? (locale === 'zh-CN' ? 'zh-CN' : 'en')
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop')
  const [localeOverride, setLocaleOverride] = useState<{
    projectId: string
    value: ShowcaseLocale
  } | null>(null)
  const [reloadTick, setReloadTick] = useState(0)
  const [copiedKey, setCopiedKey] = useState<'html' | 'listing' | null>(null)
  const [state, setState] = useState<{
    key: string
    html: string
    error: string | null
  }>({ key: '', html: '', error: null })

  const storefrontLocale: ShowcaseLocale =
    project && localeOverride?.projectId === project.id ? localeOverride.value : defaultLoc

  const activeKey = project ? `${project.id}:${storefrontLocale}:${reloadTick}` : ''
  const loading = Boolean(project) && state.key !== activeKey
  const html = state.key === activeKey ? state.html : ''
  const error = state.key === activeKey ? state.error : null

  useEffect(() => {
    if (!project) return
    let cancelled = false
    const controller = new AbortController()
    const key = `${project.id}:${storefrontLocale}:${reloadTick}`

    void fetchProjectShowcaseHtml(project.id, {
      locale: storefrontLocale,
      signal: controller.signal,
    })
      .then((markup) => {
        if (!cancelled) setState({ key, html: markup, error: null })
      })
      .catch(() => {
        if (!cancelled && !controller.signal.aborted) {
          setState({
            key,
            html: '',
            error: t('monetize.storefrontError'),
          })
        }
      })

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [project, reloadTick, storefrontLocale, t])

  const handleCopyHtml = async () => {
    if (!html) return
    try {
      await host.copyText(html)
      setCopiedKey('html')
      setTimeout(() => setCopiedKey(null), 1600)
      pushToast({ tone: 'success', title: t('monetize.storefrontHtmlCopied') })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  const handleCopyListing = async () => {
    if (!project) return
    const copyLoc = storefrontLocale === 'en' ? 'en' : storefrontLocale === 'zh-CN' ? 'zh-CN' : locale
    try {
      await host.copyText(buildGumroadXListingMarkdown(project, copyLoc))
      setCopiedKey('listing')
      setTimeout(() => setCopiedKey(null), 1600)
      pushToast({ tone: 'success', title: t('monetize.listingMdCopied') })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  const handleDownloadHtml = async () => {
    if (!project) return
    try {
      await downloadProjectShowcaseHtml(project.id, project.slug, storefrontLocale)
      pushToast({ tone: 'success', title: t('monetize.storefrontDownloaded') })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  const localeTabs: ReadonlyArray<{ id: ShowcaseLocale; label: string }> = [
    { id: 'zh-CN', label: ct('storefront.localeZh') },
    { id: 'en', label: ct('storefront.localeEn') },
    { id: 'bilingual', label: ct('storefront.localeBilingual') },
  ]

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
          <BrandingControlsCard project={project} onUpdated={() => setReloadTick((n) => n + 1)} />
          {/* Controls Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[var(--line)] bg-[var(--bg-rail)]/80 px-3 py-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 font-medium text-[var(--ok)]">
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>{t('lightbox.sandboxBadge')}</span>
              </span>

              <div className="inline-flex items-center gap-1.5">
                <Globe className="h-3.5 w-3.5 text-[var(--ink-3)]" />
                <SegmentedPill
                  size="xs"
                  value={storefrontLocale}
                  onChange={(val) => setLocaleOverride({ projectId: project.id, value: val })}
                  ariaLabel={ct('storefront.localeLabel')}
                  options={localeTabs.map((tab) => ({
                    value: tab.id,
                    label: tab.label,
                    testId: `storefront-locale-${tab.id}`,
                  }))}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <SegmentedPill
                size="xs"
                value={viewport}
                onChange={setViewport}
                ariaLabel={t('monetize.storefrontPreview')}
                options={[
                  {
                    value: 'desktop',
                    label: t('lightbox.viewportDesktop'),
                    icon: <Monitor className="h-3 w-3" />,
                    testId: 'storefront-viewport-desktop',
                  },
                  {
                    value: 'mobile',
                    label: t('lightbox.viewportVertical'),
                    icon: <Smartphone className="h-3 w-3" />,
                    testId: 'storefront-viewport-mobile',
                  },
                ]}
              />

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
