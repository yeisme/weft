import { useI18n } from '../../i18n'
import {
  ClipboardPaste,
  Code2,
  Crop,
  Globe,
  Image as ImageIcon,
  Layers,
  Pin,
  PinOff,
  Pipette,
  X,
} from 'lucide-react'
import type { ClipboardInspection, DeepLinkCapturePayload } from '../../host'

export type CapsuleTab = 'search' | 'drop' | 'recent'

export interface CapsuleHeaderProps {
  tab: CapsuleTab
  pinned: boolean
  pendingDeepLink: DeepLinkCapturePayload | null
  clipHint: ClipboardInspection | null
  showClipPill: boolean
  onSwitchTab: (tab: CapsuleTab) => void
  onCaptureRegion: () => void
  onStartEyedropper: () => void
  onPaste: () => void
  onTogglePin: () => void
  onConfirmDeepLink: () => void
  onDismissDeepLink: () => void
  onSaveClipboard: (info: ClipboardInspection) => void
  onFindSimilarColor: (hex: string) => void
  onDismissClip: () => void
}

export function CapsuleHeader({
  tab,
  pinned,
  pendingDeepLink,
  clipHint,
  showClipPill,
  onSwitchTab,
  onCaptureRegion,
  onStartEyedropper,
  onPaste,
  onTogglePin,
  onConfirmDeepLink,
  onDismissDeepLink,
  onSaveClipboard,
  onFindSimilarColor,
  onDismissClip,
}: CapsuleHeaderProps) {
  const zh = useI18n().locale === 'zh-CN'
  return (
    <>
      <div
        style={{ ['--app-region' as string]: 'drag' }}
        className="flex h-[32px] shrink-0 items-center justify-between gap-1.5 border-b border-[var(--line)] bg-[var(--bg-rail)] px-2"
      >
        <div className="flex items-center gap-1.5">
          <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] bg-[var(--accent)] font-mono text-[10px] font-bold text-[var(--accent-fg)]">
            W
          </div>
          <div
            role="tablist"
            aria-label="Capsule modes"
            style={{ ['--app-region' as string]: 'no-drag' }}
            className="at-well flex items-center rounded-[var(--radius-control-sm)] p-0.5 text-[11px]"
          >
            {(
              [
                ['search', zh ? '搜索' : 'Search'],
                ['drop', zh ? '暂存' : 'Drop'],
                ['recent', zh ? '最近' : 'Recent'],
              ] as const
            ).map(([modeId, label]) => (
              <button
                key={modeId}
                type="button"
                role="tab"
                data-testid={`capsule-tab-${modeId}`}
                aria-selected={tab === modeId}
                onClick={() => onSwitchTab(modeId)}
                className={`cursor-pointer rounded-[5px] px-2 py-0.5 font-medium transition-colors ${
                  tab === modeId
                    ? 'bg-[var(--bg-surface)] text-[var(--ink)] shadow-[var(--keycap)]'
                    : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div style={{ ['--app-region' as string]: 'no-drag' }} className="flex items-center gap-0.5">
          <button
            type="button"
            data-testid="capsule-btn-screenshot"
            aria-label="Capture screen region"
            onClick={onCaptureRegion}
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[6px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
          >
            <Crop className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            data-testid="capsule-btn-eyedropper"
            aria-label="Start screen eyedropper"
            onClick={onStartEyedropper}
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[6px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
          >
            <Pipette className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            data-testid="capsule-btn-paste"
            aria-label="Paste clipboard image into Vault"
            onClick={onPaste}
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[6px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
          >
            <ClipboardPaste className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            data-testid="capsule-pin-toggle"
            aria-label={pinned ? 'Unpin Capsule from corner' : 'Pin Capsule to corner'}
            aria-pressed={pinned}
            onClick={onTogglePin}
            className={`flex h-6 w-6 cursor-pointer items-center justify-center rounded-[6px] transition-colors ${
              pinned
                ? 'bg-[var(--signal-bg)] text-[var(--signal)]'
                : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
            }`}
          >
            {pinned ? <Pin className="h-3.5 w-3.5" /> : <PinOff className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {pendingDeepLink && (
        <div
          data-testid="capsule-deeplink-confirm"
          className="flex items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--signal-bg)] px-2.5 py-1.5 text-[11px]"
        >
          <span className="min-w-0 flex-1 truncate text-[var(--ink)]">
            {zh ? '保存' : 'Save'} {pendingDeepLink.kind} · {pendingDeepLink.url || pendingDeepLink.text}
          </span>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={onConfirmDeepLink}
              className="cursor-pointer rounded-[5px] bg-[var(--accent)] px-2 py-0.5 text-[10px] font-medium text-[var(--accent-fg)]"
            >
              {zh ? '保存' : 'Save'}
            </button>
            <button
              type="button"
              aria-label="Dismiss deep link capture"
              onClick={onDismissDeepLink}
              className="cursor-pointer rounded-[5px] p-0.5 text-[var(--ink-2)] hover:text-[var(--ink)]"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        </div>
      )}

      {showClipPill && clipHint && (
        <div
          data-testid="capsule-clipboard-pill"
          className="mx-2 mt-1 flex items-center gap-2 rounded-[8px] bg-[var(--bg-well)] px-2 py-1 text-[11px]"
        >
          {clipHint.kind === 'color' ? (
            <span
              className="h-3.5 w-3.5 shrink-0 rounded-full ring-1 ring-[var(--line-strong)]"
              style={{ backgroundColor: clipHint.colorHex || clipHint.colorRaw }}
            />
          ) : clipHint.kind === 'url' ? (
            <Globe className="h-3.5 w-3.5 shrink-0 text-[var(--signal)]" />
          ) : clipHint.kind === 'code' ? (
            <Code2 className="h-3.5 w-3.5 shrink-0 text-[var(--signal)]" />
          ) : clipHint.kind === 'files' ? (
            <Layers className="h-3.5 w-3.5 shrink-0 text-[var(--signal)]" />
          ) : (
            <ImageIcon className="h-3.5 w-3.5 shrink-0 text-[var(--signal)]" />
          )}
          <span className="min-w-0 flex-1 truncate text-[var(--ink-2)]">
            {clipHint.preview || clipHint.kind}
          </span>
          {clipHint.kind === 'color' && clipHint.colorHex && (
            <button
              type="button"
              data-testid="capsule-clip-find-color"
              onClick={() => onFindSimilarColor(clipHint.colorHex!)}
              className="cursor-pointer rounded-[5px] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink)] hover:bg-[var(--bg-hover)]"
            >
              {zh ? '相近色' : 'Similar'}
            </button>
          )}
          <button
            type="button"
            data-testid="capsule-clip-save-btn"
            onClick={() => onSaveClipboard(clipHint)}
            className="inline-flex cursor-pointer items-center gap-0.5 rounded-[5px] bg-[var(--accent)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent-fg)]"
          >
            {zh ? '保存' : 'Save'}
          </button>
          <button
            type="button"
            aria-label="Dismiss clipboard suggestion"
            onClick={onDismissClip}
            className="cursor-pointer text-[var(--ink-3)] hover:text-[var(--ink)]"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}
    </>
  )
}
