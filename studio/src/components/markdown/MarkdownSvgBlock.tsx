import { useContext, useMemo, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { QueryClientContext } from '@tanstack/react-query'
import { Check, Code2, Contrast, Download, Eye, Loader2, Maximize2, Minus, Plus, Shapes, Upload } from 'lucide-react'
import { ingestAsset } from '../../api/endpoints/vault'
import { useEmbedsT } from '../../i18n/m19EmbedsCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { Modal } from '../ui/Modal'
import { EmbedAction, EmbedFrame, EmbedNote, EmbedSource } from './MarkdownEmbedFrame'
import { downloadSvgFile, svgDisplayCap, svgFilename, svgStamp, svgTitle, svgUsesDarkInk } from './svgExport'
import { sanitizeSvg } from './svgSanitizer'

let prefixSeq = 0
/** One id namespace per card instance: two diagrams in a page may both define `#grad`. */
const nextIdPrefix = () => `wsvg${(prefixSeq += 1)}-`

/**
 * Layout for the injected `<svg>`. `fill` is set on the WRAPPER (it inherits), never on the svg
 * itself: a root `fill="none"` attribute must keep winning over it, while shapes that name no fill
 * pick up the theme ink instead of default black. `--svg-cap` (set per card from the viewBox) stops a
 * tiny viewBox-only graphic from being stretched across the whole card.
 */
const SVG_STAGE_CLASS =
  '[fill:currentColor] [&>svg]:mx-auto [&>svg]:block [&>svg]:h-auto [&>svg]:max-h-[440px] [&>svg]:max-w-[min(100%,var(--svg-cap,100%))] [&>svg]:overflow-hidden'

function SvgLightbox({ svg, title, paperCanvas, onClose }: { svg: string; title: string; paperCanvas: boolean; onClose: () => void }) {
  const et = useEmbedsT()
  const [zoom, setZoom] = useState(1)
  const step = (delta: number) => setZoom((z) => Math.min(4, Math.max(0.5, Math.round((z + delta) * 100) / 100)))
  return createPortal(
    // Portaled out of the document (a drawer's transform would capture `position: fixed`). React still bubbles
    // events through the tree, so clicks are stopped here instead of reaching a Live block's click-to-edit.
    // Keys are NOT blanket-stopped: `Modal` (Escape) and its focus trap (Tab) listen on `window`, and a stopped
    // keydown never gets there. Escape is taken here instead, so it closes only this overlay — not also a
    // drawer or zen mode listening further up.
    <div
      data-testid="weft-svg-lightbox"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.stopPropagation()
        onClose()
      }}
    >
      <Modal open onClose={onClose} title={title} subtitle={et('svg.lightboxTitle')} widthClass="max-w-5xl">
        <div className="mb-2 flex items-center justify-end gap-1">
          <EmbedAction testId="weft-svg-zoom-out" label={et('svg.zoomOut')} icon={<Minus className="h-3.5 w-3.5" />} onClick={() => step(-0.25)} disabled={zoom <= 0.5} />
          <button
            type="button"
            data-testid="weft-svg-zoom-reset"
            title={et('svg.zoomReset')}
            onClick={() => setZoom(1)}
            className="min-w-12 rounded-[var(--radius-chip)] px-1.5 py-1 text-center font-mono text-[10px] tabular-nums text-[var(--ink-2)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            {Math.round(zoom * 100)}%
          </button>
          <EmbedAction testId="weft-svg-zoom-in" label={et('svg.zoomIn')} icon={<Plus className="h-3.5 w-3.5" />} onClick={() => step(0.25)} disabled={zoom >= 4} />
        </div>
        <div
          className={`max-h-[66vh] overflow-auto rounded-[var(--radius-control)] border border-[var(--line)] p-3 ${
            paperCanvas ? 'bg-[#FAF9F6] text-[#171717]' : 'bg-[var(--bg-well)] text-[var(--ink)]'
          }`}
        >
          <div
            data-testid="weft-svg-lightbox-stage"
            style={{ width: `${zoom * 100}%` }}
            className={`mx-auto ${SVG_STAGE_CLASS} [&>svg]:max-h-none [&>svg]:w-full`}
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        </div>
      </Modal>
    </div>,
    document.body,
  )
}

/**
 * A fenced ```svg / ```weft-svg block (§4.2). The source is sanitized by `sanitizeSvg` (allowlist,
 * no scripts / foreignObject / external refs) and drawn inline; it can be inspected full-size,
 * downloaded, or saved to the vault as a real `.svg` asset. A source that cannot be drawn safely
 * (or is still streaming in) falls back to showing the text, never to throwing.
 */
export function MarkdownSvgBlock({ code }: { code: string }) {
  const et = useEmbedsT()
  const qc = useContext(QueryClientContext)
  const pushToast = useUIStore((s) => s.pushToast)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const [idPrefix] = useState(nextIdPrefix)
  const result = useMemo(() => sanitizeSvg(code, { idPrefix }), [code, idPrefix])
  const [showSource, setShowSource] = useState(false)
  const [lightbox, setLightbox] = useState(false)
  const [saving, setSaving] = useState(false)
  const [savedCode, setSavedCode] = useState<string | null>(null)
  const [paperOverride, setPaperOverride] = useState<boolean | null>(null)

  const drawable = result.ok
  const streaming = !result.ok && result.reason === 'parse' && !/<\/svg\s*>\s*$/i.test(code.trim())
  const title = result.ok ? svgTitle(result.svg) : null
  const cap = result.ok ? svgDisplayCap(result.svg) : null
  const paperCanvas = paperOverride ?? (result.ok ? svgUsesDarkInk(result.svg) : false)

  /** The standalone copy (original ids) used for download and the vault. */
  const standalone = () => {
    const clean = sanitizeSvg(code)
    return clean.ok ? clean.svg : null
  }

  const download = () => {
    const svg = standalone()
    if (svg) downloadSvgFile(svgFilename(), svg)
  }

  const saveToVault = async () => {
    const svg = standalone()
    if (!svg || saving || daemonReadonly) return
    setSaving(true)
    try {
      await ingestAsset({
        file: new File([svg], svgFilename(), { type: 'image/svg+xml' }),
        title: title ?? `${et('svg.defaultTitle')} · ${svgStamp()}`,
        source_label: 'ai-svg',
      })
      setSavedCode(code)
      void qc?.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
      void qc?.invalidateQueries({ queryKey: queryKeys.vaultFacets })
      pushToast({ tone: 'success', title: et('svg.saved') })
    } catch (err) {
      pushToast({ tone: 'error', title: et('svg.saveFailed'), description: err instanceof Error ? err.message : undefined })
    } finally {
      setSaving(false)
    }
  }

  const saved = savedCode === code
  const icon = <Shapes className="h-3 w-3" />
  return (
    <EmbedFrame
      testId="weft-svg-block"
      label={et('svg.caption')}
      icon={icon}
      badge={et('svg.badge')}
      caption={title ?? et('svg.caption')}
      actions={
        <>
          <EmbedAction
            testId="weft-svg-toggle-source"
            label={showSource || !drawable ? et('svg.showPreview') : et('svg.showSource')}
            icon={showSource ? <Eye className="h-3.5 w-3.5" /> : <Code2 className="h-3.5 w-3.5" />}
            pressed={showSource}
            disabled={!drawable}
            onClick={() => setShowSource((v) => !v)}
          />
          <EmbedAction
            testId="weft-svg-toggle-paper"
            label={et('svg.togglePaper')}
            icon={<Contrast className="h-3.5 w-3.5" />}
            pressed={paperCanvas}
            disabled={!drawable || showSource}
            onClick={() => setPaperOverride(!paperCanvas)}
          />
          <EmbedAction testId="weft-svg-inspect" label={et('svg.inspect')} icon={<Maximize2 className="h-3.5 w-3.5" />} disabled={!drawable} onClick={() => setLightbox(true)} />
          <EmbedAction testId="weft-svg-download" label={et('svg.download')} icon={<Download className="h-3.5 w-3.5" />} disabled={!drawable} onClick={download} />
          <EmbedAction
            testId="weft-svg-save"
            withLabel
            label={saving ? et('svg.saving') : saved ? et('svg.saved') : et('svg.saveToVault')}
            icon={saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : saved ? <Check className="h-3.5 w-3.5 text-[var(--ok)]" /> : <Upload className="h-3.5 w-3.5" />}
            disabled={!drawable || saving || saved || daemonReadonly}
            onClick={() => void saveToVault()}
          />
        </>
      }
      footer={
        result.ok && result.removed > 0 ? (
          <EmbedNote testId="weft-svg-sanitized" tone="warn">
            {et('svg.sanitized', { count: result.removed })}
          </EmbedNote>
        ) : !result.ok ? (
          <EmbedNote testId={streaming ? 'weft-svg-streaming' : 'weft-svg-invalid'} tone={streaming ? 'muted' : 'warn'}>
            {streaming ? et('svg.streaming') : et('svg.invalid')}
          </EmbedNote>
        ) : null
      }
    >
      {result.ok && !showSource ? (
        <div className="p-2.5">
          <button
            type="button"
            data-testid="weft-svg-render"
            aria-label={et('svg.inspect')}
            style={cap ? ({ '--svg-cap': `${cap}px` } as CSSProperties) : undefined}
            onClick={(e) => {
              e.stopPropagation()
              setLightbox(true)
            }}
            className={`block w-full cursor-zoom-in overflow-hidden rounded-[var(--radius-control-sm)] p-3 text-left transition-colors ${SVG_STAGE_CLASS} ${
              paperCanvas ? 'border border-[var(--line)] bg-[#FAF9F6] text-[#171717]' : 'text-[var(--ink)]'
            }`}
            dangerouslySetInnerHTML={{ __html: result.svg }}
          />
        </div>
      ) : (
        <EmbedSource code={code} testId="weft-svg-source" />
      )}
      {lightbox && result.ok && (
        <SvgLightbox svg={result.svg} title={title ?? et('svg.caption')} paperCanvas={paperCanvas} onClose={() => setLightbox(false)} />
      )}
    </EmbedFrame>
  )
}
