import { useRef, useState } from 'react'
import { host, type HostAdapter } from '../../host'
import { CapsuleDropShelf } from './CapsuleDropShelf'
import { CapsuleHeader } from './CapsuleHeader'
import { CapsuleLoupeOverlay } from './CapsuleLoupeOverlay'
import { CapsuleClipOffer, CapsuleLinkOffer } from './CapsuleOffers'
import { CapsuleRecentStrip } from './CapsuleRecentStrip'
import { CapsuleSearchPane } from './CapsuleSearchPane'
import { useCapsuleWords } from './capsuleWords'
import { useCapsuleController } from './useCapsuleController'

export interface CapsuleAppProps {
  adapter?: HostAdapter
  initialWindowMode?: 'capsule' | 'loupe'
}

function detectInitialWindowMode(explicit?: 'capsule' | 'loupe'): 'capsule' | 'loupe' {
  if (explicit) return explicit
  if (typeof window !== 'undefined') {
    if (new URLSearchParams(window.location.search).get('mode') === 'loupe') return 'loupe'
  }
  return 'capsule'
}

export function CapsuleApp({ adapter = host, initialWindowMode }: CapsuleAppProps) {
  const words = useCapsuleWords()
  const isStandaloneLoupe = detectInitialWindowMode(initialWindowMode) === 'loupe'
  const inputRef = useRef<HTMLInputElement>(null)
  // Files that wait to be taken in stay while another view is looked at.
  const [holding, setHolding] = useState(false)
  const ctrl = useCapsuleController(adapter, isStandaloneLoupe, words)

  if (isStandaloneLoupe || ctrl.loupeFrame) {
    return (
      <CapsuleLoupeOverlay
        frame={ctrl.loupeFrame}
        adapter={adapter}
        onClose={ctrl.handleCloseLoupe}
        onPicked={(color, format) => ctrl.setStatusMessage(words.copiedValue(format === 'oklch' ? color.oklchCss : color.hex))}
      />
    )
  }

  const clip =
    ctrl.tab === 'search' && !ctrl.clipDismissed && ctrl.clipHint && ctrl.clipHint.kind !== 'empty' && ctrl.clipHint.kind !== 'text'
      ? ctrl.clipHint
      : null
  const link = ctrl.pendingDeepLink && (
    <CapsuleLinkOffer
      capture={ctrl.pendingDeepLink}
      onKeep={() => void ctrl.handleConfirmDeepLink()}
      onDismiss={() => ctrl.setPendingDeepLink(null)}
    />
  )

  // While the desktop window is still short the foot is out of sight: then the field's line says what happened.
  const short = ctrl.tab === 'search' && (!ctrl.expanded || (adapter.kind === 'mygo' && !ctrl.tall))

  return (
    <div
      data-testid="capsule-shell"
      data-mode={ctrl.tab}
      data-pinned={ctrl.pinned ? 'true' : 'false'}
      data-expanded={ctrl.expanded ? 'true' : 'false'}
      className={`weft-capsule ${ctrl.tab === 'drop' ? 'h-[360px]' : ctrl.expanded ? 'h-[420px]' : 'h-[64px]'}`}
    >
      <CapsuleHeader
        tab={ctrl.tab}
        pinned={ctrl.pinned}
        onSwitchTab={(m) => void ctrl.handleSwitchTab(m)}
        onCaptureRegion={() => void ctrl.handleCaptureRegion()}
        onStartEyedropper={() => void ctrl.handleStartEyedropper()}
        onPaste={() => void ctrl.handlePaste()}
        onTogglePin={() => void ctrl.handleTogglePin()}
      />

      {ctrl.tab !== 'search' && link}

      {ctrl.tab === 'search' && (
        <CapsuleSearchPane
          inputRef={inputRef}
          query={ctrl.query}
          trimmed={ctrl.trimmed}
          expanded={ctrl.expanded}
          items={ctrl.items}
          searchState={ctrl.searchState}
          safeIndex={ctrl.safeIndex}
          hostKind={adapter.kind}
          said={short ? ctrl.statusMessage : null}
          offers={
            <>
              {link}
              {clip && (
                <CapsuleClipOffer
                  clip={clip}
                  onKeep={() => void ctrl.handleSaveClipboard(clip)}
                  onSimilar={(hex) => void ctrl.handleOpenMain(`/library?q=${encodeURIComponent(`color:${hex}`)}`)}
                  onDismiss={() => ctrl.setClipDismissed(true)}
                />
              )}
            </>
          }
          onFocus={() => ctrl.setFocused(true)}
          onQueryChange={(v) => {
            ctrl.setQuery(v)
            ctrl.setSelectedIndex(0)
          }}
          onKeyDown={ctrl.handleKeyDown}
          onCaptureThought={() => void ctrl.handleCaptureThought()}
          onHoverItem={ctrl.setSelectedIndex}
          onCopyRef={(asset) => void ctrl.handleCopyRef(asset)}
          onCopyAsset={(id) => void ctrl.handleCopyAssetImage(id)}
          onOpenMain={(route) => void ctrl.handleOpenMain(route)}
        />
      )}

      {(ctrl.tab === 'drop' || holding) && (
        <CapsuleDropShelf
          away={ctrl.tab !== 'drop'}
          onHold={setHolding}
          pinned={ctrl.pinned}
          onIngested={() => ctrl.setReloadSeq((n) => n + 1)}
          onStatus={(msg) => ctrl.setStatusMessage(msg)}
        />
      )}

      {ctrl.tab === 'recent' && (
        <CapsuleRecentStrip
          hostKind={adapter.kind}
          reloadSeq={ctrl.reloadSeq}
          onCopyRef={(asset) => void ctrl.handleCopyRef(asset)}
          onCopyAsset={(id) => void ctrl.handleCopyAssetImage(id)}
          onOpenMain={(route) => void ctrl.handleOpenMain(route)}
        />
      )}

      {ctrl.expanded && (
        <footer className="weft-capsule-foot">
          {ctrl.statusMessage && !short
            ? <span data-testid="capsule-status" role="status" data-said="">{ctrl.statusMessage}</span>
            : <span>{ctrl.tab === 'drop' ? words.collectKeys : ctrl.tab === 'recent' ? words.recentKeys : words.findKeys}</span>}
          <button type="button" className="weft-capsule-say" onClick={() => void ctrl.handleOpenMain('/library')}>
            {words.openWeft}
          </button>
        </footer>
      )}
    </div>
  )
}
