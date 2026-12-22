import { useI18n } from '../../i18n'
import { useRef } from 'react'
import { host, type HostAdapter } from '../../host'
import { CapsuleDropShelf } from './CapsuleDropShelf'
import { CapsuleHeader } from './CapsuleHeader'
import { CapsuleLoupeOverlay } from './CapsuleLoupeOverlay'
import { CapsuleRecentStrip } from './CapsuleRecentStrip'
import { CapsuleSearchPane } from './CapsuleSearchPane'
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
  const zh = useI18n().locale === 'zh-CN'
  const isStandaloneLoupe = detectInitialWindowMode(initialWindowMode) === 'loupe'
  const inputRef = useRef<HTMLInputElement>(null)
  const ctrl = useCapsuleController(adapter, isStandaloneLoupe)

  if (isStandaloneLoupe || ctrl.loupeFrame) {
    return (
      <CapsuleLoupeOverlay
        frame={ctrl.loupeFrame}
        adapter={adapter}
        onClose={ctrl.handleCloseLoupe}
        onPicked={(color) => ctrl.setStatusMessage(`Picked ${color.hex}`)}
      />
    )
  }

  const showClipPill =
    ctrl.tab === 'search' &&
    ctrl.expanded &&
    !ctrl.clipDismissed &&
    Boolean(ctrl.clipHint && ctrl.clipHint.kind !== 'empty' && ctrl.clipHint.kind !== 'text')

  return (
    <div
      data-testid="capsule-shell"
      data-mode={ctrl.tab}
      data-pinned={ctrl.pinned ? 'true' : 'false'}
      data-expanded={ctrl.expanded ? 'true' : 'false'}
      className={`at-card at-float weft-capsule flex w-[360px] max-w-full flex-col overflow-hidden text-[var(--ink)] ${
        ctrl.tab === 'drop' ? 'h-[360px]' : ctrl.expanded ? 'h-[420px]' : 'h-[64px]'
      }`}
    >
      <CapsuleHeader
        tab={ctrl.tab}
        pinned={ctrl.pinned}
        pendingDeepLink={ctrl.pendingDeepLink}
        clipHint={ctrl.clipHint}
        showClipPill={showClipPill}
        onSwitchTab={(m) => void ctrl.handleSwitchTab(m)}
        onCaptureRegion={() => void ctrl.handleCaptureRegion()}
        onStartEyedropper={() => void ctrl.handleStartEyedropper()}
        onPaste={() => void ctrl.handlePaste()}
        onTogglePin={() => void ctrl.handleTogglePin()}
        onConfirmDeepLink={() => void ctrl.handleConfirmDeepLink()}
        onDismissDeepLink={() => ctrl.setPendingDeepLink(null)}
        onSaveClipboard={(info) => void ctrl.handleSaveClipboard(info)}
        onFindSimilarColor={(hex) =>
          void ctrl.handleOpenMain(`/library?q=${encodeURIComponent(`color:${hex}`)}`)
        }
        onDismissClip={() => ctrl.setClipDismissed(true)}
      />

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

      {ctrl.tab === 'drop' && (
        <CapsuleDropShelf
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
        <footer className="flex shrink-0 items-center justify-between border-t border-[var(--line)] bg-[var(--bg-rail)] px-2.5 py-1 text-[10px] text-[var(--ink-3)]">
          {ctrl.statusMessage ? (
            <span data-testid="capsule-status" role="status" className="min-w-0 truncate text-[var(--ink-2)]">
              {ctrl.statusMessage}
            </span>
          ) : (
            <span>{zh ? '回车复制引用 · ⌘V 粘贴' : 'Enter copy ref · ⌘V paste'}</span>
          )}
          <button
            type="button"
            onClick={() => void ctrl.handleOpenMain('/library')}
            className="shrink-0 cursor-pointer text-[var(--ink-2)] hover:text-[var(--ink)]"
          >
            {zh ? '打开 Weft' : 'Open Weft'}
          </button>
        </footer>
      )}
    </div>
  )
}
