import {
  AlertTriangle,
  Check,
  Code2,
  Eye,
  FileText,
  Film,
  Lock,
  Music,
} from 'lucide-react'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO, QAStatus } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { isSandboxedHtmlOrSvg, resolveAssetMediaKind } from './media/mediaKind'
import { VaultEmptyState } from './VaultEmptyState'

export type VaultGalleryLayout = 'masonry' | 'grid'
export type VaultCardDensity = 'sm' | 'md' | 'lg'

interface VaultMasonryProps {
  assets: AssetDTO[]
  selectedIds: readonly string[]
  layout: VaultGalleryLayout
  density: VaultCardDensity
  hasActiveFilters: boolean
  loading: boolean
  readOnly: boolean
  onOpenLightbox: (asset: AssetDTO) => void
  onToggleMultiSelect: (assetId: string) => void
  onQuickQA: (asset: AssetDTO, qa: QAStatus) => Promise<void> | void
  onClearFilters: () => void
  onImportClick: () => void
  onPasteClick: () => void
  onSeeded: (firstAssetId?: string) => void
}

function masonryColumnsClass(density: VaultCardDensity, count: number): string {
  switch (density) {
    case 'sm':
      if (count <= 4) return 'columns-2 sm:columns-3 lg:columns-4 gap-3'
      if (count <= 10) return 'columns-2 sm:columns-4 lg:columns-5 gap-3'
      return 'columns-2 sm:columns-4 lg:columns-5 xl:columns-6 gap-3'
    case 'lg':
      return 'columns-1 sm:columns-2 lg:columns-3 gap-5'
    default:
      if (count <= 3) return 'columns-1 sm:columns-2 lg:columns-3 gap-4'
      if (count <= 8) return 'columns-2 sm:columns-3 lg:columns-4 gap-4'
      return 'columns-2 sm:columns-3 lg:columns-4 xl:columns-5 gap-4'
  }
}

function gridColumnsClass(density: VaultCardDensity): string {
  switch (density) {
    case 'sm':
      return 'grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3'
    case 'lg':
      return 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5'
    default:
      return 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4'
  }
}

export function VaultMasonry({
  assets,
  selectedIds,
  layout,
  density,
  hasActiveFilters,
  loading,
  readOnly,
  onOpenLightbox,
  onToggleMultiSelect,
  onQuickQA,
  onClearFilters,
  onImportClick,
  onPasteClick,
  onSeeded,
}: VaultMasonryProps) {
  const { locale, t } = useI18n()
  const selectedSet = new Set(selectedIds)

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-[var(--text-muted)]">
        {t('vault.loadingAssets')}
      </div>
    )
  }

  if (assets.length === 0) {
    return (
      <VaultEmptyState
        hasActiveFilters={hasActiveFilters}
        readOnly={readOnly}
        onClearFilters={onClearFilters}
        onImportClick={onImportClick}
        onPasteClick={onPasteClick}
        onSeeded={onSeeded}
      />
    )
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-[95%] pb-28 pt-5">
        <div
          data-testid="vault-masonry-grid"
          data-layout={layout}
          data-density={density}
          className={
            layout === 'masonry'
              ? masonryColumnsClass(density, assets.length)
              : gridColumnsClass(density)
          }
        >
          {assets.map((asset) => {
            const checked = selectedSet.has(asset.id)
            const mediaKind = resolveAssetMediaKind(asset)
            const isRasterImage =
              mediaKind === 'image' && !isSandboxedHtmlOrSvg(asset.blob?.mime, mediaKind)
            const hasAlpha = Boolean(
              isRasterImage && (asset.blob?.has_alpha || asset.blob?.mime === 'image/png'),
            )
            const fakeAlpha = Boolean(asset.blob?.fake_alpha_suspect)
            const thumbUrl = resolveAssetMediaUrl(asset.id, 'preview1024')
            const title = asset.title || asset.id
            const palette = asset.blob?.palette?.slice(0, 5) ?? []

            return (
              <div
                key={asset.id}
                role="button"
                tabIndex={0}
                data-testid={`vault-card-${asset.id}`}
                data-asset-id={asset.id}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || selectedIds.length > 0) {
                    e.preventDefault()
                    onToggleMultiSelect(asset.id)
                    return
                  }
                  onOpenLightbox(asset)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    onOpenLightbox(asset)
                  }
                }}
                className={`group relative overflow-hidden rounded-2xl bg-[var(--bg-panel)] transition-all duration-200 cursor-pointer focus:outline-none ${
                  layout === 'masonry' ? 'mb-4 break-inside-avoid' : 'aspect-square'
                } ${
                  checked
                    ? 'ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg-canvas)]'
                    : ''
                }`}
              >
                {/* Matte obsidian at rest; reveal delicate checkerboard ONLY on hover for RGBA PNGs */}
                <div
                  className={`relative w-full overflow-hidden bg-[var(--bg-panel)] transition-colors duration-300 ${
                    layout === 'grid' ? 'h-full' : 'min-h-[120px]'
                  } ${hasAlpha ? 'group-hover:weft-checkerboard' : ''}`}
                >
                  {isRasterImage ? (
                    <img
                      src={thumbUrl}
                      alt={title}
                      loading="lazy"
                      className={`block w-full transition-transform duration-500 group-hover:scale-[1.02] ${
                        layout === 'grid' ? 'h-full object-cover' : 'h-auto object-cover'
                      }`}
                    />
                  ) : (
                    <div className="flex aspect-[16/11] w-full flex-col items-center justify-center gap-2 bg-[var(--bg-elevated)]/70 p-5 text-center">
                      <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--bg-well)] text-[var(--pal-amber)]">
                        {mediaKind === 'video' ? (
                          <Film className="h-5 w-5" />
                        ) : mediaKind === 'audio' ? (
                          <Music className="h-5 w-5 text-[var(--pal-teal)]" />
                        ) : mediaKind === 'interactive' || asset.blob?.mime === 'image/svg+xml' ? (
                          <Code2 className="h-5 w-5 text-[var(--pal-violet)]" />
                        ) : (
                          <FileText className="h-5 w-5 text-[var(--pal-sky)]" />
                        )}
                      </span>
                      <span className="line-clamp-2 text-xs font-medium text-[var(--text-primary)]">
                        {title}
                      </span>
                      <span className="rounded-full bg-[var(--bg-canvas)]/70 px-2.5 py-0.5 font-mono text-[10px] uppercase text-[var(--text-muted)]">
                        {asset.blob?.mime || mediaKind}
                      </span>
                    </div>
                  )}
                </div>

                {/* Fake-Alpha Warning Dot ONLY when fake_alpha_suspect === true */}
                {fakeAlpha && (
                  <span
                    title={t('lightbox.fakeAlphaTitle')}
                    data-testid={`fake-alpha-dot-${asset.id}`}
                    className="absolute left-3 top-3 flex h-6 w-6 items-center justify-center rounded-full bg-[#2a1215]/85 text-[var(--danger)] backdrop-blur-md"
                  >
                    <AlertTriangle className="h-3.5 w-3.5" />
                  </span>
                )}

                {asset.sensitivity === 'restricted' && (
                  <span
                    title={locale === 'zh-CN' ? '受限敏感资产' : 'Restricted asset'}
                    className="absolute left-3 top-3 flex h-6 w-6 items-center justify-center rounded-full bg-black/70 text-[var(--amber)] backdrop-blur-md"
                    style={fakeAlpha ? { left: '2.75rem' } : undefined}
                  >
                    <Lock className="h-3 w-3" />
                  </span>
                )}

                {/* Top-Right Selection Checkbox (visible on hover or when checked) */}
                <button
                  type="button"
                  aria-label={locale === 'zh-CN' ? `选择 ${title}` : `Select ${title}`}
                  aria-pressed={checked}
                  onClick={(e) => {
                    e.stopPropagation()
                    onToggleMultiSelect(asset.id)
                  }}
                  className={`absolute right-3 top-3 flex h-7 w-7 items-center justify-center rounded-full backdrop-blur-md transition-all duration-200 cursor-pointer ${
                    checked
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)] opacity-100 shadow-md'
                      : 'bg-black/45 text-white/85 ring-1 ring-white/20 opacity-0 group-hover:opacity-100 hover:bg-black/65'
                  }`}
                >
                  <Check className={`h-3.5 w-3.5 ${checked ? 'stroke-[2.5]' : 'opacity-70'}`} />
                </button>

                {/* Hover / Selected Micro-Overlay */}
                <div
                  className={`pointer-events-none absolute inset-x-0 bottom-0 flex flex-col gap-2 bg-gradient-to-t from-[#090a0c]/95 via-[#090a0c]/60 to-transparent px-4 pb-3.5 pt-14 transition-opacity duration-200 ${
                    checked ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                  }`}
                >
                  <div className="pointer-events-auto flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-medium text-[#f2efe9]">{title}</span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {!readOnly && (
                        <button
                          type="button"
                          aria-label={locale === 'zh-CN' ? '快速通过' : 'Approve'}
                          title={locale === 'zh-CN' ? '标记为已通过' : 'Mark Approved'}
                          onClick={(e) => {
                            e.stopPropagation()
                            void onQuickQA(
                              asset,
                              asset.qa_status === 'approved' ? 'pending' : 'approved',
                            )
                          }}
                          className={`flex h-7 w-7 items-center justify-center rounded-full backdrop-blur-md transition-colors cursor-pointer ${
                            asset.qa_status === 'approved'
                              ? 'bg-[var(--emerald)] text-[#090a0c]'
                              : 'bg-black/50 text-[#eceae6] ring-1 ring-white/15 hover:bg-[var(--accent)] hover:text-[var(--accent-fg)]'
                          }`}
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label={locale === 'zh-CN' ? '打开暗房灯箱' : 'Open Lightbox'}
                        title={locale === 'zh-CN' ? '打开暗房灯箱' : 'Open Lightbox'}
                        onClick={(e) => {
                          e.stopPropagation()
                          onOpenLightbox(asset)
                        }}
                        className="flex h-7 w-7 items-center justify-center rounded-full bg-black/50 text-[#eceae6] ring-1 ring-white/15 backdrop-blur-md transition-colors hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {palette.length > 0 && (
                    <div className="flex items-center gap-1.5">
                      {palette.map((hex, i) => (
                        <span
                          key={`${hex}-${i}`}
                          title={hex.toUpperCase()}
                          className="h-2.5 w-2.5 rounded-full ring-1 ring-white/25"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
