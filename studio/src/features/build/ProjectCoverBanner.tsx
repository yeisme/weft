import { useMemo, useRef, useState, type Ref } from 'react'
import { Camera, ChevronDown, ImagePlus, Smile } from 'lucide-react'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { IconPickerPopover, WeftIconDisplay } from '../../components/icons/IconPicker'
import { getStageColor } from '../../design/stageColors'
import { useI18n } from '../../i18n'
import { useDocsT } from '../../i18n/m18DocsCopy'
import { readDocFrontmatter } from '../../components/markdown/markdownBlocks'

/** Curated cover gradients when the project has no cover asset — warm Swiss + dark editorial. */
export const COVER_GRADIENTS: readonly string[] = [
  'linear-gradient(135deg, #f3ede4 0%, #e4d8c8 55%, #cdbfa9 100%)',
  'linear-gradient(135deg, #e9e2d6 0%, #d8cdbd 50%, #b9a88f 100%)',
  'linear-gradient(135deg, #1f2937 0%, #111827 60%, #0b1220 100%)',
  'linear-gradient(135deg, #2b2a28 0%, #1a1917 55%, #0f0e0d 100%)',
]

export const PAGE_ICONS: readonly string[] = ['🎛', '📐', '✍️', '🗂', '🎨', '🧭', '📜', '🪶', '✨', '📚']

/** Stable gradient per project so the fallback cover never flickers between renders. */
export function pickCoverGradient(seed: string): string {
  let h = 0
  for (let i = 0; i < seed.length; i += 1) h = (h * 33 + seed.charCodeAt(i)) >>> 0
  return COVER_GRADIENTS[h % COVER_GRADIENTS.length] ?? COVER_GRADIENTS[0]!
}

export interface ProjectCoverBannerProps {
  project: CreatorProjectDTO
  title: string
  summary: string
  readOnly: boolean
  /** Controlled by the header's `⋯` → “Edit summary” so both surfaces agree. */
  summaryOpen: boolean
  onSummaryOpenChange: (next: boolean) => void
  onTitleChange: (next: string) => void
  onSummaryChange: (next: string) => void
  /** Writes `icon:` / `cover_y:` into the markdown frontmatter (keeps every other key intact). */
  onDocFrontmatter: (key: 'icon' | 'cover_y', value: string | number | undefined) => void
  onCoverAssetChange: (assetId: string | undefined) => void
  /**
   * Attached to the page icon + title row. The document scroll region measures it to decide when the
   * in-page title has left the viewport and the header should show the sticky title instead.
   */
  titleAnchorRef?: Ref<HTMLDivElement>
}

/**
 * #25 Cover banner + page icon + in-page title. The banner is 200px on desktop and collapses to
 * 112px (`h-28`) on `<768px` so phones see the document body sooner; the page icon shrinks 56→44px
 * in step (always overhanging the banner's bottom edge by half its size). Optional image
 * (`cover_url` → `cover_asset_id` → curated gradient); `cover_y` (0–100) sets the focus and is
 * nudged by arrow keys (±5%).
 *
 * M19: the banner lives INSIDE the document's scroll region. That region publishes
 * `--cover-progress` (0..1); `.weft-cover-frame` fades with it and `.weft-cover-layer` (the image)
 * zooms and drifts up — both neutralised under `prefers-reduced-motion` (see index.css).
 */
export function ProjectCoverBanner({
  project,
  title,
  summary,
  readOnly,
  summaryOpen,
  onSummaryOpenChange,
  onTitleChange,
  onSummaryChange,
  onDocFrontmatter,
  onCoverAssetChange,
  titleAnchorRef,
}: ProjectCoverBannerProps) {
  const { t } = useI18n()
  const dt = useDocsT()
  const setSummaryOpen = onSummaryOpenChange
  const fm = useMemo(() => readDocFrontmatter(project.markdown_doc), [project.markdown_doc])
  const coverY = fm.coverY ?? 50
  const [iconPickerOpen, setIconPickerOpen] = useState(false)
  const iconBtnRef = useRef<HTMLButtonElement>(null)

  const coverAsset = project.assets?.find((a) => a.asset_id === project.cover_asset_id)?.asset
  const imageCoverAsset = coverAsset?.blob?.media_kind === 'image' ? coverAsset : undefined
  const rawCoverSrc = project.cover_url?.trim() || imageCoverAsset?.preview_url?.trim() ||
    (imageCoverAsset && project.cover_asset_id ? resolveAssetMediaUrl(project.cover_asset_id, 'preview1024') : undefined)
  const cssCover = project.cover_url?.trim() && /^(?:linear|radial|conic)-gradient\(/i.test(project.cover_url.trim())
    ? project.cover_url.trim()
    : undefined
  const coverSrc = cssCover ? undefined : rawCoverSrc
  const imageAssets = (project.assets ?? []).filter((a) => a.asset?.blob?.media_kind === 'image')
  const gradient = pickCoverGradient(project.id + project.slug)
  const [failedCover, setFailedCover] = useState<{ src: string; failed: boolean } | null>(null)
  const hasCover = Boolean(coverSrc && !(failedCover?.failed && failedCover.src === coverSrc))

  const nudge = (e: React.KeyboardEvent) => {
    if (readOnly) return
    const step = e.shiftKey ? 10 : 5
    if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      e.preventDefault()
      onDocFrontmatter('cover_y', Math.max(0, coverY - step))
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      e.preventDefault()
      onDocFrontmatter('cover_y', Math.min(100, coverY + step))
    }
  }

  return (
    <section data-testid="build-cover-banner" className="shrink-0">
      {/* Banner: 112px on phones, 200px from `md` up. The frame fades with the scroll; the image layer zooms + drifts. */}
      <div
        data-testid="build-cover-media"
        data-has-cover={hasCover ? 'true' : undefined}
        className="weft-cover-frame relative h-28 w-full overflow-hidden bg-[var(--bg-canvas)] md:h-[200px]"
        style={{ backgroundImage: cssCover || gradient }}
      >
        {coverSrc && hasCover && (
          <div data-testid="build-cover-layer" className="weft-cover-layer absolute inset-0">
            <img
              src={coverSrc}
              alt=""
              data-testid="build-cover-image"
              draggable={false}
              style={{ objectPosition: `center ${coverY}%` }}
              onError={() => coverSrc && setFailedCover({ src: coverSrc, failed: true })}
              className="h-full w-full object-cover"
            />
          </div>
        )}
        <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/35 to-transparent" />
        {!readOnly && (
          <div className="absolute right-3 bottom-3 flex items-center gap-1">
            <button
              type="button"
              data-testid="build-cover-reposition"
              aria-label={dt('coverReposition')}
              title={dt('coverRepositionHint')}
              tabIndex={0}
              onKeyDown={nudge}
              className="inline-flex h-6 items-center gap-1 rounded-full bg-black/45 px-2 text-[10px] font-medium text-white backdrop-blur-sm hover:bg-black/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] cursor-pointer"
            >
              <Camera className="h-3 w-3" />
              <span>{dt('coverReposition')} · {coverY}%</span>
            </button>
            <CoverPicker
              images={imageAssets}
              currentId={project.cover_asset_id}
              onPick={(id) => onCoverAssetChange(id)}
              onClear={() => onCoverAssetChange(undefined)}
              emptyText={dt('coverEmpty')}
              title={dt('coverPickTitle')}
              changeLabel={dt('coverChange')}
              removeLabel={dt('coverRemove')}
            />
          </div>
        )}
      </div>

      {/* Page icon: 44px on phones / 56px from `md` up, always overlapping the banner by half its height */}
      <div className="relative mx-auto w-full max-w-[820px] px-6">
        <button
          ref={iconBtnRef}
          type="button"
          data-testid="build-page-icon"
          aria-haspopup="dialog"
          aria-expanded={iconPickerOpen}
          aria-label={dt('pageIconAria', { icon: fm.icon ?? PAGE_ICONS[0]! })}
          title={dt('pageIconChoose')}
          disabled={readOnly}
          onClick={() => !readOnly && setIconPickerOpen((v) => !v)}
          className="absolute top-[-22px] left-6 flex h-11 w-11 items-center justify-center rounded-[12px] border border-[var(--line-strong)] bg-[var(--bg-surface)] text-[20px] shadow-[var(--shadow-card)] transition-transform active:scale-95 disabled:cursor-default cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] md:top-[-28px] md:h-14 md:w-14 md:rounded-[14px] md:text-[26px]"
        >
          <WeftIconDisplay
            icon={fm.icon}
            fallback={<Smile className="h-5 w-5 text-[var(--ink-3)]" />}
            iconClassName="h-6 w-6 text-[var(--signal)]"
            emojiClassName="text-[20px] leading-none md:text-[26px]"
          />
        </button>
        <IconPickerPopover
          open={iconPickerOpen}
          anchorRef={iconBtnRef}
          value={fm.icon}
          onChange={(nextIcon) => onDocFrontmatter('icon', nextIcon)}
          onClose={() => setIconPickerOpen(false)}
          testId="build-page-icon-picker"
        />

        <div className="pt-7 pb-1.5 md:pt-10 md:pb-2">
          <div ref={titleAnchorRef} data-testid="build-title-row" className="flex items-center gap-2">
            <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: getStageColor(project.stage) }} />
            <input
              aria-label={t('build.projectTitlePlaceholder')}
              data-testid="build-project-title-input"
              value={title}
              disabled={readOnly}
              onChange={(e) => onTitleChange(e.target.value)}
              placeholder={t('build.projectTitlePlaceholder')}
              className="min-w-0 flex-1 bg-transparent text-[28px] leading-[34px] font-[650] tracking-[-0.02em] text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
            />
          </div>
          <div className="mt-1 flex items-start gap-1">
            {summaryOpen ? (
              <input
                aria-label={t('build.projectSummaryPlaceholder')}
                data-testid="build-project-summary-input"
                value={summary}
                disabled={readOnly}
                onChange={(e) => onSummaryChange(e.target.value)}
                placeholder={t('build.projectSummaryPlaceholder')}
                className="min-w-0 flex-1 bg-transparent text-[13px] leading-relaxed text-[var(--ink-2)] placeholder:text-[var(--ink-3)] focus:outline-none"
              />
            ) : (
              <span className="flex-1 text-[13px] leading-relaxed text-[var(--ink-3)]">{summary.trim() || dt('summaryPlaceholder')}</span>
            )}
            {!readOnly && (
              <button
                type="button"
                data-testid="build-summary-toggle"
                aria-label={dt('summaryToggle')}
                aria-expanded={summaryOpen}
                onClick={() => setSummaryOpen(!summaryOpen)}
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
              >
                <ChevronDown className={`h-3 w-3 transition-transform ${summaryOpen ? 'rotate-180' : ''}`} />
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}

function CoverPicker({
  images,
  currentId,
  onPick,
  onClear,
  emptyText,
  title,
  changeLabel,
  removeLabel,
}: {
  images: NonNullable<CreatorProjectDTO['assets']>
  currentId?: string
  onPick: (id: string) => void
  onClear: () => void
  emptyText: string
  title: string
  changeLabel: string
  removeLabel: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className="relative" onMouseLeave={() => setOpen(false)}>
      <button
        type="button"
        data-testid="build-cover-change"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={changeLabel}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex h-6 items-center gap-1 rounded-full bg-black/45 px-2 text-[10px] font-medium text-white backdrop-blur-sm hover:bg-black/60 cursor-pointer"
      >
        <ImagePlus className="h-3 w-3" />
        <span>{changeLabel}</span>
      </button>
      {open && (
        <div
          role="dialog"
          aria-label={title}
          data-testid="build-cover-picker"
          className="absolute right-0 bottom-8 z-20 w-64 rounded-[12px] border border-[var(--line-strong)] bg-[var(--bg-surface)] p-2 shadow-[var(--shadow-float)]"
        >
          <div className="mb-1 px-1 text-[10px] font-semibold text-[var(--ink-3)]">{title}</div>
          {images.length === 0 ? (
            <p className="px-1 pb-1 text-[11px] text-[var(--ink-3)]">{emptyText}</p>
          ) : (
            <div className="grid max-h-40 grid-cols-3 gap-1 overflow-y-auto">
              {images.map((link) => {
                const src = link.asset?.thumb_url || resolveAssetMediaUrl(link.asset_id, 'thumb256')
                const active = link.asset_id === currentId
                return (
                  <button
                    key={link.asset_id}
                    type="button"
                    data-testid={`build-cover-option-${link.asset_id}`}
                    aria-pressed={active}
                    onClick={() => {
                      onPick(link.asset_id)
                      setOpen(false)
                    }}
                    className={`aspect-[4/3] overflow-hidden rounded-[8px] border-2 bg-[var(--bg-canvas)] cursor-pointer ${active ? 'border-[var(--focus-ring)]' : 'border-transparent hover:border-[var(--line-strong)]'}`}
                  >
                    <img src={src} alt={link.asset?.title ?? ''} loading="lazy" className="h-full w-full object-cover" />
                  </button>
                )
              })}
            </div>
          )}
          {currentId && (
            <button
              type="button"
              data-testid="build-cover-remove"
              onClick={() => {
                onClear()
                setOpen(false)
              }}
              className="mt-1 w-full rounded-[8px] px-2 py-1 text-left text-[11px] text-[var(--danger)] hover:bg-[var(--danger-bg)] cursor-pointer"
            >
              {removeLabel}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
