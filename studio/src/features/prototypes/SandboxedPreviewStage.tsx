import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Activity, AlertTriangle, MapPin, RefreshCw, ShieldCheck, Sparkles, X } from 'lucide-react'
import {
  issueScreenPreviewCap,
  type DesignSystemDTO,
  type PrototypePreviewCapResponse,
  type PrototypeScreenDTO,
  type ScreenObservationDTO,
} from '../../api/endpoints/prototypes'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'
import { useUIStore } from '../../state/ui'

export interface LiveTweakEvent {
  key: string
  value: unknown
  cssVar?: string
  seq: number
}

export interface HighlightSelectorEvent {
  selector: string
  seq: number
}

export interface SandboxedPreviewStageProps {
  prototypeId: string
  screen: PrototypeScreenDTO
  designSystem?: DesignSystemDTO
  device: 'desktop' | 'tablet' | 'mobile'
  previewState: 'default' | 'loading' | 'empty' | 'error'
  pinMode: boolean
  tweaksState: Record<string, unknown>
  liveTweak: LiveTweakEvent | null
  highlightSelector?: HighlightSelectorEvent | null
  onNavigateSlug: (slug: string) => void
  onCreatePin: (pin: {
    selector: string
    element_label: string
    x_pct: number
    y_pct: number
    body: string
  }) => void
  onObservation?: (obs: ScreenObservationDTO) => void
}

function buildTokenVars(ds?: DesignSystemDTO): Record<string, string> {
  if (!ds?.tokens) return {}
  const vars: Record<string, string> = {}
  for (const [k, v] of Object.entries(ds.tokens.colors ?? {})) {
    if (v) vars[`--ds-${k.replace(/_/g, '-')}`] = v
  }
  for (const [k, v] of Object.entries(ds.tokens.typography ?? {})) {
    if (v) vars[`--ds-font-${k.replace(/_/g, '-').replace(/-font$/, '')}`] = v
  }
  for (const [k, v] of Object.entries(ds.tokens.shape ?? {})) {
    if (v) vars[`--ds-${k.replace(/_/g, '-')}`] = v
  }
  for (const [k, v] of Object.entries(ds.tokens.spacing ?? {})) {
    if (v) vars[`--ds-space-${k.replace(/_/g, '-')}`] = v
  }
  return vars
}

export function SandboxedPreviewStage({
  prototypeId,
  screen,
  designSystem,
  device,
  previewState,
  pinMode,
  tweaksState,
  liveTweak,
  highlightSelector,
  onNavigateSlug,
  onCreatePin,
  onObservation,
}: SandboxedPreviewStageProps) {
  const t = useProtoPlaybookT()
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const [cap, setCap] = useState<PrototypePreviewCapResponse | null>(null)
  const [capErr, setCapErr] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const [liveObs, setLiveObs] = useState<ScreenObservationDTO | null>(null)
  const lastObsSigRef = useRef<string>('')
  const [pendingPin, setPendingPin] = useState<{
    selector: string
    label: string
    xPct: number
    yPct: number
    outerHTML?: string
    styles?: Record<string, string>
  } | null>(null)
  const [pinText, setPinText] = useState('')

  const tokenVars = useMemo(() => buildTokenVars(designSystem), [designSystem])

  const contentKey = screen.html_blob_sha256 || String(screen.revision)

  useEffect(() => {
    let cancelled = false
    const timer = window.setTimeout(() => {
      if (cancelled) return
      setReady(false)
      setCapErr(null)
      setLiveObs(null)
      lastObsSigRef.current = ''
    }, 0)
    issueScreenPreviewCap(prototypeId, screen.id)
      .then((res) => {
        if (!cancelled) setCap(res)
      })
      .catch((err) => {
        if (!cancelled) setCapErr(err instanceof Error ? err.message : 'Preview unavailable')
      })
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [prototypeId, screen.id, contentKey])

  const postToFrame = useCallback(
    (payload: Record<string, unknown>) => {
      const win = iframeRef.current?.contentWindow
      if (!win || !cap?.bridge_nonce) return
      win.postMessage({ ...payload, nonce: cap.bridge_nonce }, '*')
    },
    [cap],
  )

  const syncAllToFrame = useCallback(() => {
    if (!cap?.bridge_nonce) return
    if (Object.keys(tokenVars).length > 0) {
      postToFrame({
        type: 'weft:host:apply-tokens',
        vars: tokenVars,
        colorMode: designSystem?.tokens?.color_mode || 'light',
      })
    }
    postToFrame({ type: 'weft:host:set-state', state: previewState })
    postToFrame({ type: 'weft:host:inspect', enabled: pinMode })
    for (const field of screen.tweaks_schema ?? []) {
      const val = tweaksState[field.key] ?? field.default
      if (val !== undefined) {
        const formatted = field.unit ? `${val}${field.unit}` : val
        postToFrame({
          type: 'weft:host:set-tweak',
          key: field.key,
          value: formatted,
          cssVar: field.css_var,
        })
      }
    }
  }, [cap?.bridge_nonce, designSystem?.tokens?.color_mode, pinMode, postToFrame, previewState, screen.tweaks_schema, tokenVars, tweaksState])

  useEffect(() => {
    if (!ready) return
    syncAllToFrame()
  }, [ready, tokenVars, previewState, pinMode, designSystem?.id, syncAllToFrame])

  useEffect(() => {
    if (!ready || !liveTweak) return
    postToFrame({
      type: 'weft:host:set-tweak',
      key: liveTweak.key,
      value: liveTweak.value,
      cssVar: liveTweak.cssVar,
    })
  }, [liveTweak, postToFrame, ready])

  useEffect(() => {
    if (!ready || !highlightSelector?.selector) return
    postToFrame({
      type: 'weft:host:highlight-selector',
      selector: highlightSelector.selector,
    })
  }, [highlightSelector, postToFrame, ready])

  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      if (!cap?.bridge_nonce) return
      if (ev.source !== iframeRef.current?.contentWindow) return
      const data = ev.data as Record<string, unknown> | null
      if (!data || data.nonce !== cap.bridge_nonce) return

      if (data.type === 'weft:proto:ready') {
        setReady(true)
      } else if (data.type === 'weft:proto:navigate' && typeof data.targetSlug === 'string') {
        onNavigateSlug(data.targetSlug)
      } else if (data.type === 'weft:proto:observation' && data.observation && typeof data.observation === 'object') {
        const rawObs = data.observation as ScreenObservationDTO
        const enriched: ScreenObservationDTO = {
          ...rawObs,
          device,
          preview_state: rawObs.preview_state || previewState,
        }
        setLiveObs(enriched)
        const sig = JSON.stringify({
          ck: contentKey,
          d: enriched.device,
          st: enriched.preview_state,
          vw: enriched.viewport_width,
          sw: enriched.scroll_width,
          ov: enriched.horizontal_overflow,
          errs: (enriched.runtime_errors ?? []).length,
          imgs: (enriched.broken_images ?? []).length,
          ctrls: (enriched.unlabeled_controls ?? []).length,
          lowC: (enriched.contrast_samples ?? []).filter((c) => !c.passes_aa).length,
        })
        if (onObservation && sig !== lastObsSigRef.current) {
          lastObsSigRef.current = sig
          onObservation(enriched)
        }
      } else if (data.type === 'weft:proto:pin' && typeof data.selector === 'string') {
        const rawStyles =
          data.styles && typeof data.styles === 'object'
            ? (data.styles as Record<string, string>)
            : undefined
        setPendingPin({
          selector: data.selector,
          label: typeof data.label === 'string' ? data.label : data.selector,
          xPct: typeof data.xPct === 'number' ? data.xPct : 50,
          yPct: typeof data.yPct === 'number' ? data.yPct : 50,
          outerHTML: typeof data.outerHTML === 'string' ? data.outerHTML : undefined,
          styles: rawStyles,
        })
        setPinText('')
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [cap?.bridge_nonce, contentKey, device, onNavigateSlug, onObservation, previewState])

  useEffect(() => {
    if (!ready) return
    const timer = window.setTimeout(() => {
      postToFrame({ type: 'weft:host:observe' })
    }, 240)
    return () => window.clearTimeout(timer)
  }, [device, postToFrame, ready])

  const liveIssueCount = useMemo(() => {
    if (!liveObs) return 0
    return (
      (liveObs.runtime_errors?.length ?? 0) +
      (liveObs.broken_images?.length ?? 0) +
      (liveObs.horizontal_overflow ? 1 : 0) +
      (liveObs.unlabeled_controls?.length ?? 0) +
      (liveObs.contrast_samples?.filter((c) => !c.passes_aa).length ?? 0)
    )
  }, [liveObs])

  const frameWidthClass =
    device === 'mobile'
      ? 'w-[390px] max-w-full'
      : device === 'tablet'
        ? 'w-[834px] max-w-full'
        : 'w-full'

  const submitPin = () => {
    if (!pendingPin || !pinText.trim()) return
    onCreatePin({
      selector: pendingPin.selector,
      element_label: pendingPin.label,
      x_pct: pendingPin.xPct,
      y_pct: pendingPin.yPct,
      body: pinText.trim(),
    })
    setPendingPin(null)
    setPinText('')
  }

  const askAgentAboutPin = () => {
    if (!pendingPin) return
    const dims =
      pendingPin.styles?.width && pendingPin.styles?.height
        ? ` [${pendingPin.styles.width}×${pendingPin.styles.height}, font ${pendingPin.styles.fontSize || ''}]`
        : ''
    const note = pinText.trim() || 'Improve this element styling and accessibility'
    const htmlCtx = pendingPin.outerHTML ? `\nHTML: ${pendingPin.outerHTML}` : ''
    const prompt = `Edit element \`${pendingPin.selector}\`${dims} on screen "${screen.title}": ${note}${htmlCtx}`
    useUIStore.setState((s) => ({
      floatingComposerOpen: true,
      agentContextPrompt: prompt,
      agentFocusNonce: s.agentFocusNonce + 1,
    }))
    setPendingPin(null)
    setPinText('')
  }

  return (
    <div
      data-testid="proto-preview-stage"
      className="relative flex min-h-0 flex-1 flex-col bg-[var(--bg-well)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--bg-surface)] px-3 py-1.5">
        <div className="flex items-center gap-2">
          <Badge tone="ok">
            <ShieldCheck className="h-3 w-3" />
            <span>{t('proto.sandboxBadge')}</span>
          </Badge>
          {cap && cap.stripped_external_scripts > 0 && (
            <Badge tone="star">
              <AlertTriangle className="h-3 w-3" />
              <span>{t('proto.strippedWarn', { count: cap.stripped_external_scripts })}</span>
            </Badge>
          )}
          {liveObs && (
            <button
              type="button"
              data-testid="proto-live-obs-pill"
              title="Re-run live DOM observation"
              onClick={() => {
                lastObsSigRef.current = ''
                postToFrame({ type: 'weft:host:observe' })
              }}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-well)] px-2 py-0.5 font-mono text-[10px] text-[var(--ink-2)] hover:border-[var(--line-strong)] cursor-pointer"
            >
              <Activity
                className={`h-3 w-3 ${liveIssueCount > 0 ? 'text-[var(--star)]' : 'text-[var(--ok)]'}`}
              />
              <span>
                {liveIssueCount > 0
                  ? `DOM: ${liveIssueCount} issue${liveIssueCount > 1 ? 's' : ''}`
                  : `DOM OK · ${liveObs.viewport_width}×${liveObs.viewport_height}`}
              </span>
              <RefreshCw className="h-2.5 w-2.5 text-[var(--ink-3)]" />
            </button>
          )}
        </div>
        <div className="flex items-center gap-2 font-mono text-[10px] text-[var(--ink-3)]">
          <span>{screen.slug}</span>
          <span>·</span>
          <span>{device}</span>
          <span>·</span>
          <span>{previewState}</span>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 items-stretch justify-center overflow-auto p-3 sm:p-4">
        <div
          className={`flex h-full min-h-[480px] flex-col overflow-hidden rounded-[12px] border border-[var(--line-strong)] bg-[var(--bg-surface)] shadow-[var(--shadow-card)] transition-[width] duration-[var(--dur-popover)] ${frameWidthClass}`}
        >
          {capErr ? (
            <div className="flex flex-1 items-center justify-center p-6 text-xs text-[var(--danger)]">
              {capErr}
            </div>
          ) : cap?.url ? (
            <iframe
              ref={iframeRef}
              key={`${screen.id}-${contentKey}-${cap.url}`}
              data-testid="proto-sandbox-iframe"
              title={screen.title}
              src={cap.url}
              sandbox="allow-scripts"
              referrerPolicy="no-referrer"
              className="h-full min-h-[480px] w-full flex-1 border-0 bg-[var(--bg-surface)]"
            />
          ) : (
            <div className="flex flex-1 items-center justify-center p-6 text-xs text-[var(--ink-3)]">
              Loading sandbox…
            </div>
          )}
        </div>
      </div>

      {pendingPin && (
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
            onChange={(e) => setPinText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submitPin()}
            placeholder={t('proto.pinPromptPlaceholder')}
            className="h-7 min-w-[180px] flex-1 rounded-[7px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--line-strong)]"
          />
          <Button size="xs" variant="secondary" data-testid="proto-pin-ask-agent" onClick={askAgentAboutPin}>
            <Sparkles className="h-3 w-3 text-[var(--signal)]" />
            <span>Ask Agent</span>
          </Button>
          <Button size="xs" variant="primary" data-testid="proto-pin-save" onClick={submitPin}>
            {t('proto.pinSave')}
          </Button>
          <button
            type="button"
            aria-label="Cancel pin"
            onClick={() => setPendingPin(null)}
            className="rounded p-1 text-[var(--ink-3)] hover:text-[var(--ink)] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  )
}
