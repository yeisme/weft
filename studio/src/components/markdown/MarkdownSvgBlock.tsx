import { useContext, useMemo, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { QueryClientContext } from '@tanstack/react-query'
import { Check, Code2, Contrast, Download, Eye, Loader2, Minus, MoreHorizontal, Plus, Upload } from 'lucide-react'
import { ingestAsset } from '../../api/endpoints/vault'
import { useEmbedsT } from '../../i18n/m19EmbedsCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { ToolMenu } from '../page/PageTools'
import { Modal } from '../ui/Modal'
import { EmbedAction, EmbedFrame, EmbedNote, EmbedSource } from './MarkdownEmbedFrame'
import { downloadSvgFile, svgDisplayCap, svgFilename, svgStamp, svgTitle, svgUsesDarkInk } from './svgExport'
import { sanitizeSvg } from './svgSanitizer'
import { useHandedOut } from './useNamedAsset'

let prefixSeq = 0
/** One id namespace per card instance: two diagrams in a page may both define `#grad`. */
const nextIdPrefix = () => `wsvg${(prefixSeq += 1)}-`

function SvgLightbox({ svg, title, paper, onClose }: { svg: string; title: string; paper: boolean; onClose: () => void }) {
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
      <Modal open onClose={onClose} title={title} widthClass="max-w-5xl">
        <div className="weft-drawing-stage" data-paper={paper || undefined}>
          <div data-testid="weft-svg-lightbox-stage" style={{ width: `${zoom * 100}%` }} dangerouslySetInnerHTML={{ __html: svg }} />
        </div>
        <div className="weft-drawing-zoom">
          <EmbedAction testId="weft-svg-zoom-out" label={et('svg.zoomOut')} icon={<Minus size={14} />} onClick={() => step(-0.25)} disabled={zoom <= 0.5} />
          <button type="button" data-testid="weft-svg-zoom-reset" title={et('svg.zoomReset')} onClick={() => setZoom(1)} className="weft-tool">{Math.round(zoom * 100)}%</button>
          <EmbedAction testId="weft-svg-zoom-in" label={et('svg.zoomIn')} icon={<Plus size={14} />} onClick={() => step(0.25)} disabled={zoom >= 4} />
        </div>
      </Modal>
    </div>,
    document.body,
  )
}

/**
 * A fenced ```svg / ```weft-svg block (§4.2): the drawing itself. The source is sanitized by `sanitizeSvg` (allowlist, no scripts
 * / foreignObject / external refs); a press on the drawing brings it closer, and it can be downloaded or saved to the vault as a
 * real `.svg` asset. A source that cannot be drawn safely (or is still streaming in) is shown as text, never thrown.
 */
export function MarkdownSvgBlock({ code }: { code: string }) {
  const et = useEmbedsT()
  const qc = useContext(QueryClientContext)
  const handedOut = useHandedOut()
  const pushToast = useUIStore((s) => s.pushToast)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const night = useUIStore((s) => s.theme === 'dark' || s.theme === 'midnight')
  const [idPrefix] = useState(nextIdPrefix)
  const result = useMemo(() => sanitizeSvg(code, { idPrefix }), [code, idPrefix])
  const [showSource, setShowSource] = useState(false)
  const [lightbox, setLightbox] = useState(false)
  const [saving, setSaving] = useState(false)
  const [savedCode, setSavedCode] = useState<string | null>(null)
  const [paperOverride, setPaperOverride] = useState<boolean | null>(null)

  const streaming = !result.ok && result.reason === 'parse' && !/<\/svg\s*>\s*$/i.test(code.trim())
  const title = result.ok ? svgTitle(result.svg) : null
  const cap = result.ok ? svgDisplayCap(result.svg) : null
  // Dark lines are drawn for a white page. On a dark one they get paper under them.
  const paper = paperOverride ?? (night && result.ok && svgUsesDarkInk(result.svg))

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
    } catch {
      pushToast({ tone: 'error', title: et('svg.saveFailed') })
    } finally {
      setSaving(false)
    }
  }

  const saved = savedCode === code
  return (
    <EmbedFrame
      testId="weft-svg-block"
      label={title ?? et('svg.caption')}
      name={title ?? et('svg.caption')}
      actions={result.ok && (
        <>
          {!handedOut && (
            <EmbedAction
              testId="weft-svg-save"
              withLabel
              label={saving ? et('svg.saving') : saved ? et('svg.saved') : et('svg.saveToVault')}
              icon={saving ? <Loader2 size={14} className="animate-spin" /> : saved ? <Check size={14} /> : <Upload size={14} />}
              disabled={saving || saved || daemonReadonly}
              onClick={() => void saveToVault()}
            />
          )}
          {showSource ? (
            <EmbedAction testId="weft-svg-show-drawing" label={et('svg.showPreview')} icon={<Eye size={14} />} pressed onClick={() => setShowSource(false)} />
          ) : (
            <ToolMenu name={idPrefix} label={et('svg.more')} icon={<MoreHorizontal size={14} />} testId="weft-svg-more" items={[
              { id: 'svg-source', label: et('svg.showSource'), icon: <Code2 size={14} />, onSelect: () => setShowSource(true) },
              { id: 'svg-paper', label: et('svg.togglePaper'), icon: <Contrast size={14} />, checked: paper, onSelect: () => setPaperOverride(!paper) },
              { id: 'svg-download', label: et('svg.download'), icon: <Download size={14} />, onSelect: download },
            ]} />
          )}
        </>
      )}
      footer={
        result.ok && result.removed > 0 ? (
          <EmbedNote testId="weft-svg-sanitized" tone="warn">{et('svg.sanitized', { count: result.removed })}</EmbedNote>
        ) : !result.ok ? (
          <EmbedNote testId={streaming ? 'weft-svg-streaming' : 'weft-svg-invalid'} tone={streaming ? 'muted' : 'warn'}>
            {streaming ? et('svg.streaming') : et('svg.invalid')}
          </EmbedNote>
        ) : null
      }
    >
      {result.ok && !showSource ? (
        <button
          type="button"
          data-testid="weft-svg-render"
          data-paper={paper || undefined}
          aria-label={et('svg.inspect')}
          title={et('svg.inspect')}
          style={cap ? ({ '--svg-cap': `${cap}px` } as CSSProperties) : undefined}
          onClick={(e) => {
            e.stopPropagation()
            setLightbox(true)
          }}
          className="weft-drawing"
          dangerouslySetInnerHTML={{ __html: result.svg }}
        />
      ) : (
        <EmbedSource code={code} testId="weft-svg-source" />
      )}
      {lightbox && result.ok && (
        <SvgLightbox svg={result.svg} title={title ?? et('svg.caption')} paper={paper} onClose={() => setLightbox(false)} />
      )}
    </EmbedFrame>
  )
}
