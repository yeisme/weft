import { useEffect, useRef, useState } from 'react'
import { Check } from 'lucide-react'
import type { StyleGuideDTO } from '../../api/endpoints/v3Interop'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { Modal } from '../../components/ui/Modal'
import { host } from '../../host'
import { useV3InteropT, type V3InteropKey } from '../../i18n/v3InteropCopy'
import { useUIStore } from '../../state/ui'
import { StyleGuidePlate } from './StyleGuidePlate'
import { CopyButton } from './V3Primitives'
import { guideCategoryLabel, paletteDots } from './v3InteropModel'
import { specimenPalette } from './v3SpecimenModel'
import './connectPages.css'

/** The whole guide in a dialog: its specimen, its colours (a press copies the value), its tags and its text. */
export function StyleGuidePreview({ guide, onClose }: { guide: StyleGuideDTO | null; onClose: () => void }) {
  const t = useV3InteropT()
  const pushToast = useUIStore((s) => s.pushToast)
  const dots = paletteDots(guide?.palette_hint)
  const roles: V3InteropKey[] = ['packs.roleGround', specimenPalette(dots)?.inkDerived ? 'packs.roleSurface' : 'packs.roleInk', 'packs.roleAccent']
  return (
    <Modal open={Boolean(guide)} onClose={onClose} title={guide?.name ?? ''} subtitle={guide?.summary} widthClass="max-w-3xl">
      {guide && (
        <div data-testid={`style-guide-sheet-${guide.slug}`} className="@container">
          <div className="grid grid-cols-1 gap-6 @min-[620px]:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
            <div className="min-w-0 space-y-4">
              <StyleGuidePlate guide={guide} t={t} />
              {dots.length > 0 && (
                <div role="group" aria-label={t('packs.palette')} className="weft-paints">
                  {dots.map((hex, i) => <Paint key={`${hex}-${i}`} hex={hex} role={t(roles[Math.min(i, 2)])} index={i} />)}
                </div>
              )}
              {(guide.tags?.length ?? 0) > 0 && (
                <p aria-label={t('packs.tags')} className="weft-words">{guide.tags.map((tag) => <span key={tag}>#{tag}</span>)}</p>
              )}
            </div>
            <div className="min-w-0 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="weft-fine">{guideCategoryLabel(guide.category, t)} · {guide.source === 'builtin' ? t('packs.builtin') : guide.source}</span>
                <CopyButton text={guide.content_md} label={t('packs.copyMd')} testId={`style-guide-sheet-copy-${guide.slug}`}
                  onCopied={() => pushToast({ tone: 'success', title: t('packs.mdCopied', { name: guide.name }) })} />
              </div>
              <div className="weft-guide-read">
                <WeftMarkdown content={guide.content_md} compact showToolbar={false} hideMeta />
              </div>
            </div>
          </div>
        </div>
      )}
    </Modal>
  )
}

/** One colour of the guide. */
function Paint({ hex, role, index }: { hex: string; role: string; index: number }) {
  const t = useV3InteropT()
  const pushToast = useUIStore((s) => s.pushToast)
  const [copied, setCopied] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const copy = async () => {
    try {
      await host.copyText(hex)
      setCopied(true)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setCopied(false), 1400)
      pushToast({ tone: 'success', title: t('packs.hexCopied', { hex }) })
    } catch {
      pushToast({ tone: 'error', title: t('common.copyFailed') })
    }
  }
  return (
    <button type="button" className="weft-paint" aria-label={t('packs.copyHex', { hex })} data-testid={`style-guide-chip-${index}`} onClick={() => void copy()}>
      <i style={{ backgroundColor: hex }} />
      <b>{role}</b>
      <small>{copied && <Check size={11} aria-hidden="true" className="text-[var(--ok)]" />}{hex.toUpperCase()}</small>
    </button>
  )
}
