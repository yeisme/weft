import { useMemo, useState } from 'react'
import { ChevronRight, ShieldAlert } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import type { V3InteropKey, V3InteropT } from '../../i18n/v3InteropCopy'
import { StatusLed } from './V3Primitives'
import { formatFrameClock, MCP_APP_METHODS, type BridgeFrameCheck, type BridgeRejectReason } from './v3InteropModel'

export interface BridgeFrame extends BridgeFrameCheck {
  seq: number
  at: number
  /** Forged by the probe row, not posted by the app. */
  probe?: boolean
}

export type ProbeKind = 'method' | 'nonce' | 'uri' | 'size'
const PROBES: Array<{ kind: ProbeKind; label: V3InteropKey }> = [
  { kind: 'method', label: 'apps.probeMethod' },
  { kind: 'nonce', label: 'apps.probeNonce' },
  { kind: 'uri', label: 'apps.probeUri' },
  { kind: 'size', label: 'apps.probeSize' },
]

const REASON_KEY: Record<BridgeRejectReason, V3InteropKey> = {
  shape: 'apps.reasonShape',
  method: 'apps.reasonMethod',
  size: 'apps.reasonSize',
  uri: 'apps.reasonUri',
  nonce: 'apps.reasonNonce',
}

/**
 * The JSON-RPC 2.0 `postMessage` wire beside the MCP Apps stage, newest frame first. Each allowlisted
 * method is a channel meter that bumps when a frame lands and filters the wire when pressed; each frame
 * is a node on the rail that rings once as it arrives (green verified, red blocked).
 */
export function BridgeInspector({
  frames,
  onClear,
  onProbe,
  canProbeNonce = false,
  t,
}: {
  frames: BridgeFrame[]
  onClear: () => void
  onProbe?: (kind: ProbeKind) => void
  canProbeNonce?: boolean
  t: V3InteropT
}) {
  const [openSeq, setOpenSeq] = useState<number | null>(null)
  const [channel, setChannel] = useState<string | null>(null)
  const counts = useMemo(() => {
    const out: Record<string, number> = {}
    for (const f of frames) if (f.verified) out[f.method] = (out[f.method] ?? 0) + 1
    return out
  }, [frames])
  const latest = frames[0]
  const shown = channel ? frames.filter((f) => f.method === channel) : frames

  return (
    <aside
      data-testid="mcp-bridge-inspector"
      aria-label={t('apps.inspector')}
      className="at-sheet flex min-w-0 flex-col overflow-hidden rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)]"
    >
      <header className="space-y-2.5 border-b border-[var(--line)] px-3 py-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2">
              <StatusLed
                state={!latest ? 'checking' : latest.verified ? 'online' : 'error'}
                label={latest ? t('apps.live') : t('apps.waiting')}
                replayKey={latest ? String(latest.seq) : undefined}
              />
              <span className="at-kicker">{t('apps.inspector')}</span>
            </div>
            <p className="at-caption">{t('apps.inspectorHint')}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <span data-testid="mcp-bridge-count" className="at-folio">
              {frames.length === 1 ? t('apps.frameOne') : t('apps.frames', { count: frames.length })}
            </span>
            <Button size="xs" variant="ghost" disabled={frames.length === 0} onClick={onClear}>
              {t('apps.clear')}
            </Button>
          </div>
        </div>
        <div role="group" aria-label={t('apps.channels')} className="grid grid-cols-2 gap-1">
          {MCP_APP_METHODS.map((m) => {
            const count = counts[m] ?? 0
            const on = channel === m
            return (
              <button
                key={m}
                type="button"
                aria-pressed={on}
                aria-label={t('apps.channelAria', { method: m })}
                data-testid={`mcp-bridge-allow-${m}`}
                onClick={() => setChannel(on ? null : m)}
                className={`v3-tint flex min-w-0 cursor-pointer items-center justify-between gap-2 rounded-[8px] border px-2 py-1 font-mono text-[10px] ${
                  on
                    ? 'border-[var(--signal-border)] bg-[var(--signal-bg)] text-[var(--signal)]'
                    : 'border-[var(--line)] bg-[var(--bg-well)] text-[var(--ink-2)]'
                }`}
              >
                <span className="truncate">{m}</span>
                <span key={count} className={`v3-pop at-numeral text-[12px] leading-none ${count > 0 ? 'text-[var(--ink)]' : 'text-[var(--ink-3)]'}`}>
                  {count}
                </span>
              </button>
            )
          })}
        </div>
      </header>
      {channel && (
        <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--signal-bg)] px-3 py-1.5 text-[10px] text-[var(--ink-2)]">
          <span className="truncate font-mono">{t('apps.filtered', { method: channel })}</span>
          <button type="button" onClick={() => setChannel(null)} className="v3-tint shrink-0 cursor-pointer rounded-[6px] px-1.5 py-0.5 font-medium text-[var(--signal)]">
            {t('apps.showAll')}
          </button>
        </div>
      )}
      {frames.length === 0 ? (
        <div className="space-y-1.5 px-3 py-4">
          <p className="at-caption flex items-center gap-2">
            <StatusLed state="checking" />
            {t('apps.inspectorEmpty')}
          </p>
          <p className="at-caption pl-[15px]">{t('apps.interactHint')}</p>
        </div>
      ) : (
        <ol className="v3-rail max-h-[420px] min-h-0 flex-1 overflow-y-auto py-1">
          {shown.map((f) => (
            <FrameRow
              key={f.seq}
              frame={f}
              open={openSeq === f.seq}
              onToggle={() => setOpenSeq((cur) => (cur === f.seq ? null : f.seq))}
              t={t}
            />
          ))}
        </ol>
      )}
      {onProbe && (
        <footer className="mt-auto space-y-1.5 border-t border-[var(--line)] px-3 py-2.5">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-3 w-3 shrink-0 text-[var(--danger)]" aria-hidden="true" />
            <span className="at-kicker">{t('apps.probe')}</span>
          </div>
          <p className="at-caption">{t('apps.probeHint')}</p>
          <div role="group" aria-label={t('apps.probe')} className="flex flex-wrap gap-1">
            {PROBES.map((p) => {
              const waiting = p.kind === 'nonce' && !canProbeNonce
              return (
                <button
                  key={p.kind}
                  type="button"
                  data-testid={`mcp-bridge-probe-${p.kind}`}
                  disabled={waiting}
                  title={waiting ? t('apps.probeNonceWait') : undefined}
                  onClick={() => onProbe(p.kind)}
                  className="v3-tint cursor-pointer rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-2)] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {t(p.label)}
                </button>
              )
            })}
          </div>
        </footer>
      )}
    </aside>
  )
}

function FrameRow({ frame, open, onToggle, t }: { frame: BridgeFrame; open: boolean; onToggle: () => void; t: V3InteropT }) {
  const reason = frame.reason ? t(REASON_KEY[frame.reason]) : undefined
  const tone = frame.verified ? 'text-[var(--ok)]' : 'text-[var(--danger)]'
  return (
    <li data-testid={`mcp-bridge-frame-${frame.seq}`} className="v3-rise">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="v3-tint flex w-full cursor-pointer items-center gap-2.5 py-1.5 pl-[14px] pr-3 text-left"
      >
        <span
          aria-hidden="true"
          data-verified={frame.verified}
          className={`v3-ping relative z-[1] h-[11px] w-[11px] shrink-0 rounded-full bg-current ring-2 ring-[var(--bg-surface)] ${tone}`}
        />
        <span className="min-w-0 truncate font-mono text-[10.5px] font-medium text-[var(--ink)]">{frame.method}</span>
        {frame.probe && (
          <span className="shrink-0 rounded-full border border-[var(--line)] px-1.5 font-mono text-[9px] uppercase tracking-[0.06em] text-[var(--ink-3)]">
            {t('apps.probeTag')}
          </span>
        )}
        <span className="at-folio shrink-0">{formatFrameClock(frame.at)}</span>
        <span title={reason} className={`ml-auto shrink-0 text-[10px] font-medium ${tone}`}>
          {frame.verified ? t('apps.verified') : t('apps.blocked')}
        </span>
        <ChevronRight
          aria-hidden="true"
          className={`h-3 w-3 shrink-0 text-[var(--ink-3)] transition-transform duration-[var(--dur-micro)] ease-[var(--ease-spring)] motion-reduce:transition-none ${
            open ? 'rotate-90' : ''
          }`}
        />
      </button>
      {open && (
        <div className="v3-unfold space-y-1 pb-2.5 pl-[35px] pr-3">
          {reason && <p className="text-[10px] font-medium text-[var(--danger)]">{reason}</p>}
          {frame.id && <div className="at-folio">id {frame.id}</div>}
          <pre
            data-testid={`mcp-bridge-payload-${frame.seq}`}
            className="at-well max-h-48 overflow-auto rounded-[10px] p-2.5 font-mono text-[10px] leading-relaxed text-[var(--ink)]"
          >
            {JSON.stringify(frame.params, null, 2)}
          </pre>
        </div>
      )}
    </li>
  )
}
