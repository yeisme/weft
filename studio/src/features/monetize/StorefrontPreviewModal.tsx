import { useEffect, useState } from 'react'
import { AlertCircle, Check, ChevronRight, Code2, Copy, Download } from 'lucide-react'
import { downloadProjectShowcaseHtml, fetchProjectShowcaseHtml, type ShowcaseLocale } from '../../api/endpoints/projects'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { Choice } from '../../components/page/PageBar'
import { Say } from '../../components/page/Part'
import { Modal } from '../../components/ui/Modal'
import { Skeleton } from '../../components/ui/Skeleton'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'
import { useUIStore } from '../../state/ui'
import '../share/delivery.css'
import { BrandingControlsCard } from './BrandingControlsCard'
import { buildGumroadXListingMarkdown } from './monetizeCopy'

interface StorefrontPreviewModalProps {
  project: CreatorProjectDTO | null
  initialLocale?: ShowcaseLocale
  readOnly?: boolean
  onClose: () => void
}

/** The page of a work as others would see it, with its language, its foot and what can be taken from it. */
export function StorefrontPreviewModal({ project, initialLocale, readOnly, onClose }: StorefrontPreviewModalProps) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const { ct } = useCraftT()
  const pushToast = useUIStore((s) => s.pushToast)

  const defaultLoc: ShowcaseLocale = initialLocale ?? (zh ? 'zh-CN' : 'en')
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop')
  const [localeOverride, setLocaleOverride] = useState<{ projectId: string; value: ShowcaseLocale } | null>(null)
  const [reloadTick, setReloadTick] = useState(0)
  // Folded in at first: a dialog gives the keyboard to its first field, and that would scroll past the page itself.
  const [footOpen, setFootOpen] = useState(false)
  const [copiedKey, setCopiedKey] = useState<'html' | 'listing' | null>(null)
  const [state, setState] = useState<{ key: string; html: string; error: string | null }>({ key: '', html: '', error: null })

  const storefrontLocale: ShowcaseLocale = project && localeOverride?.projectId === project.id ? localeOverride.value : defaultLoc
  const activeKey = project ? `${project.id}:${storefrontLocale}:${reloadTick}` : ''
  const loading = Boolean(project) && state.key !== activeKey
  const html = state.key === activeKey ? state.html : ''
  const error = state.key === activeKey ? state.error : null

  useEffect(() => {
    if (!project) return
    let cancelled = false
    const controller = new AbortController()
    const key = `${project.id}:${storefrontLocale}:${reloadTick}`

    void fetchProjectShowcaseHtml(project.id, { locale: storefrontLocale, signal: controller.signal })
      .then((markup) => {
        if (!cancelled) setState({ key, html: markup, error: null })
      })
      .catch(() => {
        if (!cancelled && !controller.signal.aborted) setState({ key, html: '', error: t('monetize.storefrontError') })
      })

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [project, reloadTick, storefrontLocale, t])

  const copy = async (key: 'html' | 'listing', text: string) => {
    try {
      await host.copyText(text)
      setCopiedKey(key)
      setTimeout(() => setCopiedKey(null), 1600)
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  const download = async () => {
    if (!project) return
    try {
      await downloadProjectShowcaseHtml(project.id, project.slug, storefrontLocale)
      pushToast({ tone: 'success', title: t('monetize.storefrontDownloaded') })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  return (
    <Modal open={Boolean(project)} onClose={onClose} title={project ? `${t('monetize.storefrontPreview')} · ${project.title}` : ''} widthClass="max-w-5xl">
      {project && (
        <div data-testid="storefront-preview-modal" className="grid gap-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <Choice label={ct('storefront.localeLabel')} value={storefrontLocale} onChange={(value) => setLocaleOverride({ projectId: project.id, value })}
              options={([['zh-CN', 'storefront.localeZh'], ['en', 'storefront.localeEn'], ['bilingual', 'storefront.localeBilingual']] as const)
                .map(([value, key]) => ({ value, label: ct(key), testId: `storefront-locale-${value}` }))} />
            <Choice label={zh ? '屏幕' : 'Screen'} value={viewport} onChange={setViewport}
              options={[
                { value: 'desktop', label: t('lightbox.viewportDesktop'), testId: 'storefront-viewport-desktop' },
                { value: 'mobile', label: zh ? '手机' : 'Phone', testId: 'storefront-viewport-mobile' },
              ]} />
            <div className="ml-auto flex flex-wrap items-center gap-1">
              <button type="button" className="weft-tool" data-testid="copy-storefront-html" disabled={!html} onClick={() => void copy('html', html)}>
                {copiedKey === 'html' ? <Check size={14} /> : <Code2 size={14} />}<span>{copiedKey === 'html' ? t('common.copied') : t('monetize.copyStorefrontHtml')}</span>
              </button>
              <button type="button" className="weft-tool" data-testid="download-storefront-html" disabled={!html} onClick={() => void download()}>
                <Download size={14} /><span>{zh ? '下载网页' : 'Download the page'}</span>
              </button>
              <button type="button" className="weft-tool" data-testid="copy-gumroad-x-md"
                onClick={() => void copy('listing', buildGumroadXListingMarkdown(project, storefrontLocale === 'bilingual' ? locale : storefrontLocale))}>
                {copiedKey === 'listing' ? <Check size={14} /> : <Copy size={14} />}<span>{copiedKey === 'listing' ? t('common.copied') : zh ? '复制发布文案' : 'Copy launch text'}</span>
              </button>
            </div>
          </div>

          <div className="weft-storefront">
            {loading ? (
              <div className="w-full" aria-busy="true"><Skeleton shape="block" h={320} /></div>
            ) : error ? (
              <Say tone="bad" role="alert" icon={<AlertCircle size={15} />}>
                <span>{t('monetize.storefrontError')}</span>
                <button type="button" className="weft-tool" onClick={() => setReloadTick((n) => n + 1)}>{t('monetize.retry')}</button>
              </Say>
            ) : (
              <iframe data-testid="storefront-preview-iframe" title={project.title} srcDoc={html} sandbox="allow-scripts"
                style={{ width: viewport === 'mobile' ? '390px' : '100%' }} className="bg-white" />
            )}
          </div>
          <p className="text-[12px] leading-[18px] text-[var(--ink-3)]">{zh ? '预览和你的素材库隔开运行，页面里的脚本读不到它。' : 'The preview runs apart from your library: scripts in the page cannot reach it.'}</p>

          <div className="border-t border-[var(--line)]">
            <button type="button" className="weft-more" data-testid="storefront-foot" aria-expanded={footOpen} onClick={() => setFootOpen((was) => !was)}>{zh ? '署名和页脚' : 'Credit and footer'}<ChevronRight size={14} aria-hidden="true" /></button>
            {footOpen && <BrandingControlsCard key={project.id} project={project} readOnly={readOnly} onUpdated={() => setReloadTick((n) => n + 1)} />}
          </div>
        </div>
      )}
    </Modal>
  )
}
