import { MapPin, Sparkles, X } from 'lucide-react'
import { Button } from '../../components/ui/Button'

export interface PendingPinDraft {
  selector: string
  label: string
  styles?: { width?: number; height?: number }
}

export function ProtoPinComposer({
  pendingPin,
  pinText,
  placeholder,
  saveLabel,
  onChangeText,
  onAskAgent,
  onSave,
  onCancel,
}: {
  pendingPin: PendingPinDraft
  pinText: string
  placeholder: string
  saveLabel: string
  onChangeText: (v: string) => void
  onAskAgent: () => void
  onSave: () => void
  onCancel: () => void
}) {
  return (
    <div
      data-testid="proto-pin-composer"
      className="mx-4 mb-3 flex flex-wrap items-center gap-2 rounded-[12px] border border-[var(--signal-border)] bg-[var(--bg-elevated)] p-2.5 shadow-[var(--shadow-float)]"
    >
      <span className="inline-flex items-center gap-1 rounded bg-[var(--signal-bg)] px-2 py-0.5 font-mono text-[10px] text-[var(--signal)]">
        <MapPin className="h-3 w-3" />
        <span className="max-w-[160px] truncate">{pendingPin.label}</span>
      </span>
      {pendingPin.styles?.width && pendingPin.styles?.height && (
        <span className="rounded bg-[var(--bg-well)] px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--ink-3)]">
          {pendingPin.styles.width}×{pendingPin.styles.height}
        </span>
      )}
      <input
        type="text"
        autoFocus
        data-testid="proto-pin-input"
        value={pinText}
        onChange={(e) => onChangeText(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && onSave()}
        placeholder={placeholder}
        className="h-7 min-w-[180px] flex-1 rounded-[7px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--line-strong)]"
      />
      <Button size="xs" variant="secondary" data-testid="proto-pin-ask-agent" onClick={onAskAgent}>
        <Sparkles className="h-3 w-3 text-[var(--signal)]" />
        <span>Ask Agent</span>
      </Button>
      <Button size="xs" variant="primary" data-testid="proto-pin-save" onClick={onSave}>
        {saveLabel}
      </Button>
      <button
        type="button"
        aria-label="Cancel pin"
        onClick={onCancel}
        className="rounded p-1 text-[var(--ink-3)] hover:text-[var(--ink)] cursor-pointer"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}
