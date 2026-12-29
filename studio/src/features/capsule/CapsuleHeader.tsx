import { ClipboardPaste, Crop, Pin, Pipette } from 'lucide-react'
import { WeftMarkIcon } from '../../components/icons/WeftIcons'
import { useCapsuleWords } from './capsuleWords'

export type CapsuleTab = 'search' | 'drop' | 'recent'

export interface CapsuleHeaderProps {
  tab: CapsuleTab
  pinned: boolean
  onSwitchTab: (tab: CapsuleTab) => void
  onCaptureRegion: () => void
  onStartEyedropper: () => void
  onPaste: () => void
  onTogglePin: () => void
}

/** The first line: the window is held by it, the three views are words, the four things to do are signs. */
export function CapsuleHeader({ tab, pinned, onSwitchTab, onCaptureRegion, onStartEyedropper, onPaste, onTogglePin }: CapsuleHeaderProps) {
  const words = useCapsuleWords()
  const views = [['search', words.search], ['drop', words.collect], ['recent', words.recent]] as const
  const acts = [
    { id: 'screenshot', name: words.screenshot, Sign: Crop, act: onCaptureRegion },
    { id: 'eyedropper', name: words.eyedropper, Sign: Pipette, act: onStartEyedropper },
    { id: 'paste', name: words.pasteClipboard, Sign: ClipboardPaste, act: onPaste },
  ]
  return (
    <div style={{ ['--app-region' as string]: 'drag' }} className="weft-capsule-head">
      <span className="weft-capsule-mark" aria-hidden><WeftMarkIcon size={20} /></span>
      <div role="tablist" aria-label={words.views} style={{ ['--app-region' as string]: 'no-drag' }} className="weft-capsule-views">
        {views.map(([id, name]) => (
          <button key={id} type="button" role="tab" data-testid={`capsule-tab-${id}`} aria-selected={tab === id} className="weft-capsule-view" onClick={() => onSwitchTab(id)}>
            {name}
          </button>
        ))}
      </div>
      <div style={{ ['--app-region' as string]: 'no-drag' }} className="weft-capsule-tools">
        {acts.map(({ id, name, Sign, act }) => (
          <button key={id} type="button" data-testid={`capsule-btn-${id}`} className="weft-icon-btn" data-size="sm" aria-label={name} title={name} onClick={act}>
            <Sign size={15} />
          </button>
        ))}
        <button type="button" data-testid="capsule-pin-toggle" className="weft-icon-btn" data-size="sm" aria-pressed={pinned}
          aria-label={words.pin} title={pinned ? words.pinnedTitle : words.pinTitle} onClick={onTogglePin}>
          <Pin size={15} fill={pinned ? 'currentColor' : 'none'} />
        </button>
      </div>
    </div>
  )
}
