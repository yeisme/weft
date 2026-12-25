import { useCallback, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type Ref } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ImagePlus, MoveVertical, Smile } from 'lucide-react'
import { listAssets } from '../../api/endpoints/vault'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { IconPickerPopover, WeftIconDisplay } from '../../components/icons/IconPicker'
import { readDocFrontmatter } from '../../components/markdown/markdownBlocks'
import { Popover } from '../../components/ui/Popover'
import { useI18n } from '../../i18n'
import { useDocsT } from '../../i18n/m18DocsCopy'
import { pictureUrl } from '../vault/media/mediaKind'

export interface ProjectCoverBannerProps {
  project: CreatorProjectDTO
  title: string
  summary: string
  readOnly: boolean
  /** Controlled by the header's `⋯` → “Edit summary” so both surfaces agree. */
  summaryOpen: boolean
  onTitleChange: (next: string) => void
  onSummaryChange: (next: string) => void
  /** Writes `icon:` / `cover_y:` into the markdown frontmatter (keeps every other key intact). */
  onDocFrontmatter: (key: 'icon' | 'cover_y', value: string | number | undefined) => void
  /** Links another image as the cover (`undefined` clears it). */
  onCoverAssetChange: (assetId: string | undefined) => void
  /** Measured by the scroll region to know when the in-page title has left the viewport. */
  titleAnchorRef?: Ref<HTMLDivElement>
}

/** One line that grows with its words. Return goes on instead of breaking the line. */
function GrowingLine({ value, onChange, ...rest }: { value: string; onChange: (next: string) => void } & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'>) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const fit = () => { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px` }
    fit()
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit)
    if (el.parentElement) watch?.observe(el.parentElement)
    return () => watch?.disconnect()
  }, [value])
  return (
    <textarea ref={ref} rows={1} value={value} onChange={(e) => onChange(e.target.value.replace(/\s*\n\s*/g, ' '))}
      onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.blur() } }} {...rest} />
  )
}

/**
 * The head of a document: its picture, its sign, its title and one sentence. Without a picture there is simply none. A
 * picture is moved by dragging it, or with the arrow keys.
 */
export function ProjectCoverBanner({
  project, title, summary, readOnly, summaryOpen, onTitleChange, onSummaryChange, onDocFrontmatter, onCoverAssetChange, titleAnchorRef,
}: ProjectCoverBannerProps) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const dt = useDocsT()
  const fm = useMemo(() => readDocFrontmatter(project.markdown_doc), [project.markdown_doc])
  const saved = fm.coverY ?? 50
  /** Where the picture is while it is dragged, and where it was put until the document has been saved with it. */
  const [held, setHeld] = useState<number | null>(null)
  const [put, setPut] = useState<{ y: number; over: number } | null>(null)
  const moving = held !== null
  const y = held ?? (put?.over === saved ? put.y : saved)
  const [iconOpen, setIconOpen] = useState(false)
  const [pickOpen, setPickOpen] = useState(false)
  const [broken, setBroken] = useState<string | null>(null)
  const iconRef = useRef<HTMLButtonElement>(null)
  const pickRef = useRef<HTMLButtonElement>(null)
  const drag = useRef<{ from: number; y: number; range: number } | null>(null)
  const closePick = useCallback(() => setPickOpen(false), [])

  const linked = project.assets?.find((a) => a.asset_id === project.cover_asset_id)?.asset
  const url = project.cover_url?.trim() || pictureUrl(linked, 'preview1024')
  const gradient = url && /^(?:linear|radial|conic)-gradient\(/i.test(url) ? url : undefined
  const src = gradient ? undefined : url
  const picture = Boolean(src) && broken !== src
  const cover = picture || Boolean(gradient)

  const place = (next: number) => { const at = Math.max(0, Math.min(100, Math.round(next))); setPut({ y: at, over: saved }); if (at !== saved) onDocFrontmatter('cover_y', at) }
  const nudge = (e: KeyboardEvent) => {
    const step = (e.shiftKey ? 10 : 5) * (e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0)
    if (step) { e.preventDefault(); if (moving) setHeld(Math.max(0, Math.min(100, y + step))); else place(y + step) }
    else if (e.key === 'Escape' && moving) { e.preventDefault(); e.stopPropagation(); setHeld(null) }
  }
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    const img = e.currentTarget.querySelector('img')
    if (!moving || !img || (e.target as HTMLElement).closest('button')) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    // How far the picture can travel behind the frame.
    drag.current = { from: e.clientY, y, range: Math.max(1, (img.clientWidth * img.naturalHeight) / (img.naturalWidth || 1) - img.clientHeight) }
  }
  const onMove = (e: PointerEvent) => {
    const at = drag.current
    if (at) setHeld(Math.max(0, Math.min(100, at.y - ((e.clientY - at.from) / at.range) * 100)))
  }

  const iconPicker = <IconPickerPopover open={iconOpen} anchorRef={iconRef} value={fm.icon} onChange={(icon) => onDocFrontmatter('icon', icon)} onClose={() => setIconOpen(false)} testId="build-page-icon-picker" />
  const pickerButton = (className?: string) => (
    <button ref={pickRef} type="button" className={className} data-testid="build-cover-change" aria-haspopup="dialog" aria-expanded={pickOpen} onClick={() => setPickOpen(!pickOpen)}>
      <ImagePlus size={15} />{cover ? dt('coverChange') : zh ? '加封面' : 'Add cover'}
    </button>
  )
  return (
    <section data-testid="build-cover-banner" className="shrink-0">
      {cover && (
        <div data-testid="build-cover-media" data-has-cover={picture || undefined} data-moving={moving || undefined} className="weft-doc-cover" style={gradient ? { backgroundImage: gradient } : undefined}
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}>
          {picture && <img src={src} alt="" data-testid="build-cover-image" draggable={false} style={{ objectPosition: `center ${y}%` }} onError={() => setBroken(src!)} />}
          {moving && <p className="weft-doc-cover-hint">{zh ? '上下拖动图片，或按 ↑ ↓' : 'Drag the picture up or down, or use ↑ ↓'}</p>}
          {!readOnly && (
            <div className="weft-doc-cover-tools">
              {picture && (
                <button type="button" data-testid="build-cover-reposition" aria-pressed={moving} title={dt('coverRepositionHint')} onKeyDown={nudge} onClick={() => { if (moving) { place(y); setHeld(null) } else setHeld(y) }}>
                  <MoveVertical size={14} />{moving ? (zh ? '放好了' : 'Done') : dt('coverReposition')}
                </button>
              )}
              {!moving && pickerButton()}
            </div>
          )}
        </div>
      )}

      <div className="weft-doc-column weft-doc-head">
        {fm.icon && (
          <button ref={iconRef} type="button" className="weft-doc-icon" data-testid="build-page-icon" aria-haspopup="dialog" aria-expanded={iconOpen} aria-label={dt('pageIconAria', { icon: fm.icon })} title={dt('pageIconChoose')} disabled={readOnly} onClick={() => setIconOpen(!iconOpen)}>
            <WeftIconDisplay icon={fm.icon} iconClassName="h-9 w-9 text-[var(--ink)]" emojiClassName="text-[40px] leading-none" />
          </button>
        )}
        {!readOnly && (!fm.icon || !cover) && (
          <div className="weft-doc-tools">
            {!fm.icon && (
              <button ref={iconRef} type="button" className="weft-tool" data-testid="build-page-icon" aria-haspopup="dialog" aria-expanded={iconOpen} onClick={() => setIconOpen(!iconOpen)}>
                <Smile size={15} />{zh ? '加图标' : 'Add icon'}
              </button>
            )}
            {!cover && pickerButton('weft-tool')}
          </div>
        )}
        {iconPicker}
        <div ref={titleAnchorRef} data-testid="build-title-row">
          <GrowingLine className="weft-doc-name" aria-label={t('build.projectTitlePlaceholder')} data-testid="build-project-title-input" value={title} disabled={readOnly} onChange={onTitleChange} placeholder={t('build.projectTitlePlaceholder')} />
        </div>
        {(summaryOpen || summary.trim()) && (
          <GrowingLine className="weft-doc-summary" aria-label={t('build.projectSummaryPlaceholder')} data-testid="build-project-summary-input" value={summary} disabled={readOnly} onChange={onSummaryChange} placeholder={dt('summaryPlaceholder')} />
        )}
      </div>
      <Popover open={pickOpen} anchorRef={pickRef} onClose={closePick} name="build-cover" label={dt('coverPickTitle')} align="end" width={336} testId="build-cover-picker">
        <CoverPictures project={project} onPick={(id) => { onCoverAssetChange(id); closePick() }} />
      </Popover>
    </section>
  )
}

/** The pictures of this document first, then the newest ones of the library. */
function CoverPictures({ project, onPick }: { project: CreatorProjectDTO; onPick: (id: string | undefined) => void }) {
  const dt = useDocsT()
  const { data, isPending } = useQuery({ queryKey: ['coverPictures'], queryFn: ({ signal }) => listAssets({ type: 'image', limit: 40 }, signal), staleTime: 60_000, retry: false })
  const mine = (project.assets ?? []).flatMap((link) => link.asset ?? [])
  const pictures = [...mine, ...(data?.items ?? []).filter((asset) => !mine.some((item) => item.id === asset.id))].filter((asset) => pictureUrl(asset))
  return (
    <>
      <h3 className="mb-2 text-[13px] font-semibold text-[var(--ink)]">{dt('coverPickTitle')}</h3>
      {pictures.length === 0 && !isPending ? <p className="text-[13px] leading-5 text-[var(--ink-2)]">{dt('coverEmpty')}</p> : (
        <div className="grid max-h-[268px] grid-cols-3 gap-2 overflow-y-auto p-0.5" aria-busy={isPending}>
          {pictures.map((asset) => (
            <button key={asset.id} type="button" data-testid={`build-cover-option-${asset.id}`} aria-pressed={asset.id === project.cover_asset_id} title={asset.title} onClick={() => onPick(asset.id)}
              className="aspect-[4/3] cursor-pointer overflow-hidden rounded-[10px] bg-[var(--bg-tile)] outline-offset-2 hover:outline-2 hover:outline-[var(--line-control)] aria-pressed:outline-2 aria-pressed:outline-[var(--signal)]">
              <img src={pictureUrl(asset)} alt={asset.title} loading="lazy" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}
      {project.cover_asset_id && (
        <button type="button" data-testid="build-cover-remove" className="weft-menu-row mt-2 !text-[var(--danger)]" onClick={() => onPick(undefined)}>{dt('coverRemove')}</button>
      )}
    </>
  )
}
