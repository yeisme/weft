import { useEffect, useRef, useState, type CSSProperties } from 'react'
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

/**
 * The full style guide in a dialog: the specimen plate large, its palette as paint chips that copy
 * their hex on a click, the tags, and the read-only Markdown with a one-click copy.
 */
export function StyleGuidePreview({ guide, onClose }: { guide: StyleGuideDTO | null; onClose: () => void }) {
  const t = useV3InteropT()
  const pushToast = useUIStore((s) => s.pushToast)
  const dots = paletteDots(guide?.palette_hint)
  const roles: V3InteropKey[] = ['packs.roleGround', specimenPalette(dots)?.inkDerived ? 'packs.roleSurface' : 'packs.roleInk', 'packs.roleAccent']
  return (
    <Modal open={Boolean(guide)} onClose={onClose} title={guide?.name ?? ''} subtitle={guide?.summary} widthClass="max-w-3xl">
      {guide && (
        <div data-testid={`style-guide-sheet-${guide.slug}`} className="@container">
          <div className="grid grid-cols-1 gap-5 @min-[620px]:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
            <div className="min-w-0 space-y-4">
              <StyleGuidePlate guide={guide} t={t} className="at-sheet" />
              {dots.length > 0 && (
                <div className="space-y-2">
                  <div className="at-kicker">{t('packs.palette')}</div>
                  <div className="flex flex-wrap gap-2.5 pt-1">
                    {dots.map((hex, i) => (
                      <PaintChip key={`${hex}-${i}`} hex={hex} role={t(roles[Math.min(i, 2)])} index={i} />
                    ))}
                  </div>
                </div>
              )}
              {(guide.tags?.length ?? 0) > 0 && (
                <div className="space-y-1.5">
                  <div className="at-kicker">{t('packs.tags')}</div>
                  <div className="flex flex-wrap gap-1">
                    {guide.tags.map((tag) => (
                      <span key={tag} className="rounded-full border border-[var(--line)] bg-[var(--bg-well)] px-2 py-0.5 font-mono text-[10px] text-[var(--ink-2)]">
                        #{tag}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="min-w-0 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="at-kicker">
                  {guideCategoryLabel(guide.category, t)} · {guide.source === 'builtin' ? t('packs.builtin') : guide.source}
                </span>
                <CopyButton
                  text={guide.content_md}
                  label={t('packs.copyMd')}
                  testId={`style-guide-sheet-copy-${guide.slug}`}
                  onCopied={() => pushToast({ tone: 'success', title: t('packs.mdCopied', { name: guide.name }) })}
                />
              </div>
              <div className="at-well max-h-[52vh] overflow-y-auto rounded-[12px] p-4">
                <WeftMarkdown content={guide.content_md} compact showToolbar={false} hideMeta />
              </div>
            </div>
          </div>
        </div>
      )}
    </Modal>
  )
}

/** A paint chip pulled from the deck: leans a little at rest, straightens under the pointer, copies its hex. */
function PaintChip({ hex, role, index }: { hex: string; role: string; index: number }) {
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
    <button
      type="button"
      aria-label={t('packs.copyHex', { hex })}
      data-testid={`style-guide-chip-${index}`}
      onClick={() => void copy()}
      style={{ '--v3-lean': `${index % 2 ? 1.4 : -1.2}deg` } as CSSProperties}
      className="v3-chip at-paper flex w-[86px] cursor-pointer flex-col overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--bg-surface)] text-left"
    >
      <span className="block h-14 w-full" style={{ backgroundColor: hex, boxShadow: 'inset 0 -1px 0 rgb(var(--shadow-rgb) / 0.12)' }} />
      <span className="space-y-0.5 px-2 py-1.5">
        <span className="block text-[10px] font-semibold text-[var(--ink)]">{role}</span>
        <span className="flex items-center gap-1 font-mono text-[10px] text-[var(--ink-3)]">
          {copied && <Check aria-hidden="true" className="h-2.5 w-2.5 text-[var(--ok)]" />}
          {hex.toUpperCase()}
        </span>
      </span>
    </button>
  )
}
