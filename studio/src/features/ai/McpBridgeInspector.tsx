import { useMemo, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import type { V3InteropKey, V3InteropT } from '../../i18n/v3InteropCopy'
import { useI18n } from '../../i18n'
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

/** What the app posts to its host, newest first, behind one line. Each allowed method can be looked at alone. */
export function BridgeInspector({ frames, onClear, onProbe, canProbeNonce = false, t }: {
  frames: BridgeFrame[]
  onClear: () => void
  onProbe?: (kind: ProbeKind) => void
  canProbeNonce?: boolean
  t: V3InteropT
}) {
  const zh = useI18n().locale === 'zh-CN'
  const [openSeq, setOpenSeq] = useState<number | null>(null)
  const [channel, setChannel] = useState<string | null>(null)
  const counts = useMemo(() => {
    const out: Record<string, number> = {}
    for (const f of frames) if (f.verified) out[f.method] = (out[f.method] ?? 0) + 1
    return out
  }, [frames])
  const shown = channel ? frames.filter((f) => f.method === channel) : frames

  return (
    <section data-testid="mcp-bridge-inspector" aria-label={t('apps.inspector')}>
      <details className="weft-opens">
        <summary className="weft-more">
          <span>{zh ? '它发来的消息' : 'What it sends'}</span>
          <span data-testid="mcp-bridge-count" className="weft-fine">{frames.length === 1 ? t('apps.frameOne') : t('apps.frames', { count: frames.length })}</span>
          <ChevronRight size={14} aria-hidden="true" />
        </summary>
        <div className="weft-opened">
          <p className="weft-fine">{t('apps.inspectorHint')}</p>
          <div className="weft-subtabs">
            <div role="group" aria-label={t('apps.channels')} className="weft-tabs">
              {MCP_APP_METHODS.map((m) => (
                <button key={m} type="button" className="weft-tab" aria-pressed={channel === m} aria-label={t('apps.channelAria', { method: m })} data-testid={`mcp-bridge-allow-${m}`}
                  onClick={() => setChannel((now) => (now === m ? null : m))}>
                  <span className="font-mono">{m}</span><small>{counts[m] ?? 0}</small>
                </button>
              ))}
            </div>
          </div>
          {channel && (
            <div className="weft-tail-line">
              <span>{t('apps.filtered', { method: channel })}</span>
              <button type="button" className="weft-more" onClick={() => setChannel(null)}>{t('apps.showAll')}</button>
            </div>
          )}
          {frames.length === 0 ? <p className="weft-part-none">{t('apps.inspectorEmpty')} {t('apps.interactHint')}</p> : (
            <ol className="weft-wire">
              {shown.map((f) => <FrameRow key={f.seq} frame={f} open={openSeq === f.seq} onToggle={() => setOpenSeq((cur) => (cur === f.seq ? null : f.seq))} t={t} />)}
            </ol>
          )}
          <div className="weft-tail-line">
            <button type="button" className="weft-more" disabled={frames.length === 0} onClick={onClear}>{t('apps.clear')}</button>
            {onProbe && (
              <div role="group" aria-label={t('apps.probe')} className="flex flex-wrap items-center gap-x-4">
                <span>{t('apps.probe')}{zh ? '：' : ':'}</span>
                {PROBES.map((p) => {
                  const waiting = p.kind === 'nonce' && !canProbeNonce
                  return (
                    <button key={p.kind} type="button" className="weft-more" data-testid={`mcp-bridge-probe-${p.kind}`} disabled={waiting} title={waiting ? t('apps.probeNonceWait') : undefined}
                      onClick={() => onProbe(p.kind)}>{t(p.label)}</button>
                  )
                })}
              </div>
            )}
          </div>
          {onProbe && <p className="weft-fine">{t('apps.probeHint')}</p>}
        </div>
      </details>
    </section>
  )
}

function FrameRow({ frame, open, onToggle, t }: { frame: BridgeFrame; open: boolean; onToggle: () => void; t: V3InteropT }) {
  const reason = frame.reason ? t(REASON_KEY[frame.reason]) : undefined
  return (
    <li data-testid={`mcp-bridge-frame-${frame.seq}`}>
      <button type="button" className="weft-wire-row" aria-expanded={open} onClick={onToggle}>
        <span>{frame.method}</span>
        {frame.probe && <small>{t('apps.probeTag')}</small>}
        <small>{formatFrameClock(frame.at)}</small>
        <small className="weft-wire-verdict" data-tone={frame.verified ? undefined : 'bad'} title={reason}>{frame.verified ? t('apps.verified') : t('apps.blocked')}</small>
        <ChevronRight size={13} aria-hidden="true" />
      </button>
      {open && (
        <div className="pb-2">
          {reason && <p className="text-[12px] leading-[18px] text-[var(--danger)]">{reason}</p>}
          {frame.id && <p className="weft-fine">id {frame.id}</p>}
          <pre data-testid={`mcp-bridge-payload-${frame.seq}`} className="weft-snippet">{JSON.stringify(frame.params, null, 2)}</pre>
        </div>
      )}
    </li>
  )
}
