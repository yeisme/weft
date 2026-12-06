import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO, QAStatus } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { LightboxInspectorPane } from './LightboxInspectorPane'

type LightboxBackdrop = 'checker' | 'dark' | 'light'

interface AssetLightboxProps {
  asset?: AssetDTO
  hasPrev: boolean
  hasNext: boolean
  readOnly: boolean
  onClose: () => void
  onPrev: () => void
  onNext: () => void
  onQuickQA: (asset: AssetDTO, qa: QAStatus) => Promise<void> | void
  onUpdated: (asset: AssetDTO) => void
  onDeleted: (assetId: string) => void
  onFindSimilarColor: (hex: string) => void
}

export function AssetLightbox({
  asset,
  hasPrev,
  hasNext,
  readOnly,
  onClose,
  onPrev,
  onNext,
  onQuickQA,
  onUpdated,
  onDeleted,
  onFindSimilarColor,
}: AssetLightboxProps) {
  const { t } = useI18n()
  const [backdrop, setBackdrop] = useState<LightboxBackdrop>('checker')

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
      if (e.key === 'ArrowLeft' && hasPrev) {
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

  const blob = asset.blob
  const backdropClass =
    backdrop === 'checker'
      ? 'weft-checkerboard'
      : backdrop === 'light'
        ? 'bg-[#f4f2ed]'
        : 'bg-[#090a0c]'

  return (
    <div
      data-testid="asset-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={asset.title || asset.id}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-md sm:p-6"
    >
      <div className="weft-card weft-float grid h-[90vh] w-full max-w-6xl grid-cols-1 overflow-hidden rounded-3xl lg:grid-cols-12">
        <div
          className={`relative flex min-h-[300px] items-center justify-center lg:col-span-8 ${backdropClass}`}
        >
          <img
            src={resolveAssetMediaUrl(asset.id, 'preview1024')}
            alt={asset.title || asset.id}
            className="max-h-[82vh] max-w-full object-contain p-6"
          />

          <div className="weft-glass absolute left-4 top-4 flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[11px] text-[var(--text-primary)]">
            <span className="max-w-[200px] truncate font-medium">{asset.title || asset.id}</span>
            {blob?.width && blob?.height && (
              <span className="font-mono text-[var(--text-secondary)]">
                {blob.width}×{blob.height}
              </span>
            )}
          </div>

          <div className="weft-glass absolute right-4 top-4 flex items-center gap-0.5 rounded-full p-0.5 text-[11px]">
            {(
              [
                ['checker', t('lightbox.backdropChecker')],
                ['dark', t('lightbox.backdropDark')],
                ['light', t('lightbox.backdropLight')],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setBackdrop(mode)}
                className={`rounded-full px-2.5 py-1 transition-colors cursor-pointer ${
                  backdrop === mode
                    ? 'bg-[var(--accent)] font-medium text-[var(--accent-fg)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {hasPrev && (
            <button
              type="button"
              onClick={onPrev}
              aria-label="Previous asset"
              className="weft-glass absolute left-4 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-[var(--text-primary)] transition-transform hover:scale-105 cursor-pointer"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
          )}
          {hasNext && (
            <button
              type="button"
              onClick={onNext}
              aria-label="Next asset"
              className="weft-glass absolute right-4 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-[var(--text-primary)] transition-transform hover:scale-105 cursor-pointer"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          )}

          {!readOnly && (
            <div className="weft-glass absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full p-1 text-[11px]">
              {(
                [
                  ['approved', '1', t('vault.qaApproved')],
                  ['rejected', '2', t('vault.qaRejected')],
                  ['pending', '3', t('vault.qaPending')],
                ] as const
              ).map(([status, keyHint, label]) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => void onQuickQA(asset, status)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-medium transition-colors cursor-pointer ${
                    asset.qa_status === status
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/65 hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span className="font-mono text-[10px] opacity-60">{keyHint}</span>
                  <span>{label}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <LightboxInspectorPane
          asset={asset}
          readOnly={readOnly}
          onClose={onClose}
          onUpdated={onUpdated}
          onDeleted={onDeleted}
          onFindSimilarColor={onFindSimilarColor}
        />
      </div>
    </div>
  )
}
