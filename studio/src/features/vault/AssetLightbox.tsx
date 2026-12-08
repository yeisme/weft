import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, PanelRightClose, PanelRightOpen, Star, X } from 'lucide-react'
import {
  listTranslations,
  translationQueryKeys,
  type TranslationLocale,
} from '../../api/endpoints/translate'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO, QAStatus } from '../../api/types.gen'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { BilingualBar, type BilingualViewMode } from '../../components/translation/BilingualBar'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'
import { AssetInspector } from './AssetInspector'
import { AudioStage } from './media/AudioStage'
import { DocumentStage } from './media/DocumentStage'
import { ImageStage, type LightboxBackdrop } from './media/ImageStage'
import { VideoStage } from './media/VideoStage'
import { isSandboxedHtmlOrSvg, resolveAssetMediaKind } from './media/mediaKind'

interface AssetLightboxProps {
  asset?: AssetDTO
  compareUrl?: string
  hasPrev: boolean
  hasNext: boolean
  readOnly: boolean
  onClose: () => void
  onPrev: () => void
  onNext: () => void
  onQuickQA: (asset: AssetDTO, qa: QAStatus) => Promise<void> | void
  onQuickRate?: (asset: AssetDTO, rating: number) => Promise<void> | void
  onUpdated: (asset: AssetDTO) => void
  onDeleted: (assetId: string) => void
  onFindSimilarColor: (hex: string) => void
  onFilterByTag?: (tag: string) => void
  onSelectAssetId?: (assetId: string) => void
}

export function AssetLightbox({
  asset,
  compareUrl,
  hasPrev,
  hasNext,
  readOnly,
  onClose,
  onPrev,
  onNext,
  onQuickQA,
  onQuickRate,
  onUpdated,
  onDeleted,
  onFindSimilarColor,
  onFilterByTag,
  onSelectAssetId,
}: AssetLightboxProps) {
  const { locale, t } = useI18n()
  const { ct } = useCraftT()
  const [backdrop, setBackdrop] = useState<LightboxBackdrop>('checker')
  const [inspectorOpen, setInspectorOpen] = useState(true)
  const [bilingualView, setBilingualView] = useState<BilingualViewMode>('original')

  const blob = asset?.blob
  const mediaKind = asset ? resolveAssetMediaKind(asset) : 'image'
  const isHtmlOrSvg = asset ? isSandboxedHtmlOrSvg(blob?.mime, mediaKind) : false
  const isPdf = (blob?.mime ?? '').toLowerCase() === 'application/pdf'
  const supportsBilingualDoc = Boolean(asset) && mediaKind === 'document' && !isHtmlOrSvg && !isPdf

  const translationsQuery = useQuery({
    queryKey: translationQueryKeys.entity('asset', asset?.id ?? ''),
    queryFn: ({ signal }) => listTranslations('asset', asset!.id, signal),
    enabled: supportsBilingualDoc && Boolean(asset?.id),
    retry: false,
    staleTime: 20_000,
  })
  const translations = useMemo(() => translationsQuery.data?.items ?? [], [translationsQuery.data?.items])

  useEffect(() => {
    if (!asset) return
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const editable =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
        return
      }
      if (editable) return
      const kind = resolveAssetMediaKind(asset)
      if (e.key === ' ' && kind !== 'video' && kind !== 'audio' && !target?.closest('button, a')) {
        e.preventDefault()
        onClose()
        return
      }
      if (e.key.toLowerCase() === 'i' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault()
        setInspectorOpen((v) => !v)
      } else if (e.key === 'ArrowLeft' && hasPrev) {
        e.preventDefault()
        onPrev()
      } else if (e.key === 'ArrowRight' && hasNext) {
        e.preventDefault()
        onNext()
      } else if (!readOnly && e.key === '1') {
        e.preventDefault()
        void onQuickQA(asset, 'approved')
      } else if (!readOnly && e.key === '2') {
        e.preventDefault()
        void onQuickQA(asset, 'rejected')
      } else if (!readOnly && e.key === '3') {
        e.preventDefault()
        void onQuickQA(asset, 'pending')
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [asset, hasNext, hasPrev, onClose, onNext, onPrev, onQuickQA, readOnly])

  if (!asset) return null

  const useSandboxedDocument = mediaKind === 'document' || mediaKind === 'interactive' || isHtmlOrSvg
  const originalUrl = asset.content_url || resolveAssetMediaUrl(asset.id, 'original')
  const imageUrl = asset.preview_url || resolveAssetMediaUrl(asset.id, 'preview1024')
  const targetLocale: TranslationLocale =
    bilingualView === 'zh-CN' || bilingualView === 'en'
      ? bilingualView
      : locale === 'zh-CN'
        ? 'en'
        : 'zh-CN'
  const activeTr = translations.find((tr) => tr.locale === targetLocale)
  const translatedMarkdown = activeTr
    ? [
        activeTr.title ? `# ${activeTr.title}` : '',
        activeTr.summary ? `> ${activeTr.summary}` : '',
        activeTr.markdown_doc || activeTr.note || '',
      ]
        .filter(Boolean)
        .join('\n\n')
    : ''

  const mediaKindLabel = t(`media.${mediaKind}` as 'media.image')

  return (
    <div
      data-testid="asset-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={asset.title || asset.id}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      className="fixed inset-0 z-50 flex items-stretch bg-black/80"
    >
      <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden bg-[var(--bg-canvas)]">
        {mediaKind === 'video' ? (
          <VideoStage src={originalUrl} title={asset.title || asset.id} readOnly={readOnly} />
        ) : mediaKind === 'audio' ? (
          <AudioStage
            src={originalUrl}
            title={asset.title || asset.id}
            mime={blob?.mime}
            durationMs={blob?.duration_ms}
          />
        ) : supportsBilingualDoc && bilingualView !== 'original' ? (
          <div className="flex h-full w-full flex-col overflow-hidden bg-[var(--bg-canvas)] px-6 pb-14 pt-16">
            <div
              className={`mx-auto grid min-h-0 w-full max-w-5xl flex-1 gap-3 overflow-hidden ${
                bilingualView === 'bilingual' ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'
              }`}
            >
              {bilingualView === 'bilingual' && (
                <div className="flex min-h-0 flex-col overflow-hidden rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)]">
                  <div className="border-b border-[var(--line)] bg-[var(--bg-rail)] px-3 py-1.5 text-[10px] font-medium text-[var(--ink-2)]">
                    {ct('bilingual.leftSource')}
                  </div>
                  <div className="min-h-0 flex-1 overflow-auto p-4">
                    <WeftMarkdown
                      content={[
                        asset.title ? `# ${asset.title}` : '',
                        asset.summary ? `> ${asset.summary}` : '',
                        asset.note || asset.excerpt || '',
                      ]
                        .filter(Boolean)
                        .join('\n\n')}
                      showToolbar={false}
                      onAssetClick={onSelectAssetId}
                    />
                  </div>
                </div>
              )}
              <div className="flex min-h-0 flex-col overflow-hidden rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)]">
                <div className="flex items-center justify-between border-b border-[var(--line)] bg-[var(--bg-rail)] px-3 py-1.5 text-[10px] font-medium text-[var(--ink-2)]">
                  <span>{targetLocale === 'zh-CN' ? '中文' : 'English'}</span>
                  {activeTr?.stale && (
                    <span className="text-[var(--star)]">{ct('bilingual.stale')}</span>
                  )}
                </div>
                <div className="min-h-0 flex-1 overflow-auto p-4">
                  {translatedMarkdown ? (
                    <WeftMarkdown
                      content={translatedMarkdown}
                      showToolbar={bilingualView !== 'bilingual'}
                      onAssetClick={onSelectAssetId}
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center p-6 text-center text-xs text-[var(--ink-3)]">
                      {ct('bilingual.emptyHint', {
                        locale: targetLocale === 'zh-CN' ? '中文' : 'English',
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : useSandboxedDocument ? (
          <DocumentStage
            src={originalUrl}
            mime={blob?.mime}
            mediaKind={mediaKind}
            title={asset.title || asset.id}
            onAssetClick={onSelectAssetId}
          />
        ) : (
          <ImageStage
            key={asset.id}
            src={imageUrl}
            alt={asset.title || asset.id}
            compareUrl={compareUrl}
            backdrop={backdrop}
            onChangeBackdrop={setBackdrop}
          />
        )}

        {/* Top-left metadata pill */}
        <div className="weft-glass absolute left-3 top-3 z-10 flex items-center gap-2 rounded-[6px] px-2.5 py-1 text-[11px] text-[var(--ink)]">
          <span className="max-w-[200px] truncate font-medium">{asset.title || asset.id}</span>
          {blob?.width && blob?.height && (
            <span className="font-mono text-[var(--ink-2)]">
              {blob.width}×{blob.height}
            </span>
          )}
          <span className="rounded-[4px] bg-[var(--bg-rail)] px-1.5 py-0.5 text-[10px] text-[var(--ink-2)]">
            {mediaKindLabel}
          </span>
        </div>

        {/* Top-center bilingual toggle for document/note assets */}
        {supportsBilingualDoc && (
          <div className="weft-glass absolute left-1/2 top-3 z-10 -translate-x-1/2 rounded-[6px] px-2 py-1">
            <BilingualBar
              entityType="asset"
              entityId={asset.id}
              activeView={bilingualView}
              onChangeView={setBilingualView}
              translations={translations}
              bilingualTarget={targetLocale}
              readOnly={readOnly}
              compact
              allowBilingualSplit
            />
          </div>
        )}

        {/* Top-right controls */}
        <div className="absolute right-3 top-3 z-10 flex items-center gap-1.5">
          <button
            type="button"
            data-testid="lightbox-toggle-inspector"
            title={t('lightbox.toggleInspector')}
            aria-label={t('lightbox.toggleInspector')}
            aria-pressed={inspectorOpen}
            onClick={() => setInspectorOpen((v) => !v)}
            className="weft-glass flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--ink)] cursor-pointer"
          >
            {inspectorOpen ? <PanelRightClose className="h-3.5 w-3.5" /> : <PanelRightOpen className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close lightbox"
            className="weft-glass flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--ink)] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {hasPrev && (
          <button
            type="button"
            onClick={onPrev}
            aria-label="Previous asset"
            className="weft-glass absolute left-3 top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-[6px] text-[var(--ink)] cursor-pointer"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
        )}
        {hasNext && (
          <button
            type="button"
            onClick={onNext}
            aria-label="Next asset"
            className="weft-glass absolute right-3 top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-[6px] text-[var(--ink)] cursor-pointer"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        )}

        {!readOnly && (
          <div className="weft-glass absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 rounded-[6px] p-1 text-[11px]">
            {(
              [
                ['approved', '1', t('inspector.qaApproved')],
                ['rejected', '2', t('inspector.qaRejected')],
                ['pending', '3', t('inspector.qaPending')],
              ] as const
            ).map(([status, keyHint, label]) => (
              <button
                key={status}
                type="button"
                onClick={() => void onQuickQA(asset, status)}
                className={`inline-flex items-center gap-1.5 rounded-[4px] px-2.5 py-0.5 font-medium transition-colors cursor-pointer ${
                  asset.qa_status === status
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
                }`}
              >
                <span className="font-mono text-[10px] opacity-60">{keyHint}</span>
                <span>{label}</span>
              </button>
            ))}
            {onQuickRate && (
              <div className="ml-1 flex items-center gap-0.5 border-l border-[var(--line)] pl-2 pr-1">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-label={`Rate ${n} stars`}
                    onClick={() => void onQuickRate(asset, asset.rating === n ? 0 : n)}
                    className={`rounded p-0.5 cursor-pointer ${
                      asset.rating >= n ? 'text-[var(--star)]' : 'text-[var(--ink-3)] hover:text-[var(--star)]'
                    }`}
                  >
                    <Star className={`h-3 w-3 ${asset.rating >= n ? 'fill-current' : ''}`} />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {inspectorOpen && (
        <aside
          data-testid="lightbox-inspector-rail"
          className="h-full w-[296px] shrink-0 border-l border-[var(--line)] bg-[var(--bg-rail)]"
        >
          <AssetInspector
            assetId={asset.id}
            initialAsset={asset}
            readOnly={readOnly}
            onUpdated={onUpdated}
            onDeleted={onDeleted}
            onFilterByColor={onFindSimilarColor}
            onFilterByTag={onFilterByTag}
          />
        </aside>
      )}
    </div>
  )
}
