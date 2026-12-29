import { Code2, Files, Globe, Image as ImageIcon, PencilLine, X } from 'lucide-react'
import type { ClipboardInspection, DeepLinkCapturePayload } from '../../host'
import { useCapsuleWords } from './capsuleWords'

const SIGNS = { url: Globe, code: Code2, files: Files, image: ImageIcon }

/** A link or a line that something outside asks to have kept: one line, and nothing happens without a word. */
export function CapsuleLinkOffer({ capture, onKeep, onDismiss }: {
  capture: DeepLinkCapturePayload
  onKeep: () => void
  onDismiss: () => void
}) {
  const words = useCapsuleWords()
  const Sign = capture.kind === 'url' ? Globe : PencilLine
  const what = capture.url || capture.text
  return (
    <div data-testid="capsule-deeplink-confirm" role="group" aria-label={words.linkAsks} className="weft-capsule-offer">
      <Sign size={15} aria-hidden />
      <span title={what}>{what}</span>
      <button type="button" className="weft-capsule-say" onClick={onKeep}>{words.keep}</button>
      <button type="button" className="weft-icon-btn" data-size="sm" aria-label={words.discard} title={words.discard} onClick={onDismiss}>
        <X size={14} />
      </button>
    </div>
  )
}

/** What is on the clipboard just now, and the way to keep it. */
export function CapsuleClipOffer({ clip, onKeep, onSimilar, onDismiss }: {
  clip: ClipboardInspection
  onKeep: () => void
  onSimilar: (hex: string) => void
  onDismiss: () => void
}) {
  const words = useCapsuleWords()
  const Sign = SIGNS[clip.kind as keyof typeof SIGNS] ?? PencilLine
  const what = words.copied(clip)
  return (
    <div data-testid="capsule-clipboard-pill" className="weft-capsule-offer">
      {clip.kind === 'color'
        ? <i className="weft-capsule-swatch" style={{ backgroundColor: clip.colorHex || clip.colorRaw }} />
        : <Sign size={15} aria-hidden />}
      <span title={what}>{what}</span>
      {clip.kind === 'color' && clip.colorHex && (
        <button type="button" data-testid="capsule-clip-find-color" className="weft-capsule-say" onClick={() => onSimilar(clip.colorHex!)}>
          {words.similar}
        </button>
      )}
      <button type="button" data-testid="capsule-clip-save-btn" className="weft-capsule-say" onClick={onKeep}>{words.keep}</button>
      <button type="button" className="weft-icon-btn" data-size="sm" aria-label={words.notNow} title={words.notNow} onClick={onDismiss}>
        <X size={14} />
      </button>
    </div>
  )
}
