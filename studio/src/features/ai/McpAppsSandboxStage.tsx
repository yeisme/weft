import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AppWindow, Ban, CloudOff, Columns2, Images, LayoutTemplate, RotateCw, ShieldCheck, SwatchBook } from 'lucide-react'
import {
  getMcpAppPreviewUrl,
  listMcpApps,
  v3InteropQueryKeys,
  type MCPAppDescriptorDTO,
} from '../../api/endpoints/v3Interop'
import { Button } from '../../components/ui/Button'
import { PartialDataNotice } from '../../components/ui/PartialDataNotice'
import { Skeleton } from '../../components/ui/Skeleton'
import { useV3InteropT, type V3InteropT } from '../../i18n/v3InteropCopy'
import { BridgeInspector, type BridgeFrame, type ProbeKind } from './McpBridgeInspector'
import { CopyButton, SectionHead } from './V3Primitives'
import { inspectBridgeFrame, isValidMcpAppTarget, MCP_APP_FRAME_BYTE_CAP, resolveMcpAppUri } from './v3InteropModel'
import './v3InteropCraft.css'

const MAX_FRAMES = 50
const APP_ICON: Record<string, typeof AppWindow> = {
  'prototype-stage': LayoutTemplate,
  'library-picker': Images,
  'asset-compare': Columns2,
  'playbook-spec': SwatchBook,
}

/**
 * `/ai?tab=mcp` → MCP Apps, a host frame: pick one of the `ui://weft/...` apps from the index tabs, set
 * its id slot in the address bar, and the app is matted on the stage in a `sandbox="allow-scripts"`
 * iframe (never `allow-same-origin`). Only messages whose `event.source` is this iframe's window are
 * read; each is checked by `inspectBridgeFrame` and lands on the JSON-RPC wire beside the stage.
 */
export function McpAppsSandboxStage() {
  const t = useV3InteropT()
  const appsQuery = useQuery({
    queryKey: v3InteropQueryKeys.mcpApps,
    queryFn: ({ signal }) => listMcpApps(signal),
    staleTime: 5 * 60_000,
    retry: false,
  })
  const apps = useMemo(() => appsQuery.data?.apps ?? [], [appsQuery.data])
  const [activeId, setActiveId] = useState('')
  const [targetDraft, setTargetDraft] = useState('')
  const [targetId, setTargetId] = useState('')
  const [reloadNonce, setReloadNonce] = useState(0)
  const [frames, setFrames] = useState<BridgeFrame[]>([])
  const [noncePinned, setNoncePinned] = useState(false)
  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const pinnedNonceRef = useRef<string | null>(null)
  const seqRef = useRef(0)

  const active = apps.find((a) => a.id === activeId) ?? apps[0] ?? null
  const templated = Boolean(active?.uriTemplate.includes('{id}'))
  const activeUri = active ? resolveMcpAppUri(active, templated ? targetId : '') : ''
  const draftInvalid = targetDraft.trim() !== '' && !isValidMcpAppTarget(targetDraft)

  // A layout effect, not a passive one: it runs in the same task as the commit that mounts the iframe,
  // so the listener is in place before the app's `ui/report-ready` can arrive. A passive effect can run
  // after a fast (cached) document has already fired DOMContentLoaded, and the handshake is then lost.
  useLayoutEffect(() => {
    if (!activeUri) return
    const onMessage = (ev: MessageEvent) => {
      const frameWindow = iframeRef.current?.contentWindow
      if (!frameWindow || ev.source !== frameWindow) return
      const check = inspectBridgeFrame(ev.data, { uri: activeUri, pinnedNonce: pinnedNonceRef.current })
      if (check.verified && check.nonce && !pinnedNonceRef.current) {
        pinnedNonceRef.current = check.nonce
        setNoncePinned(true)
      }
      seqRef.current += 1
      const entry: BridgeFrame = { ...check, seq: seqRef.current, at: Date.now() }
      setFrames((prev) => [entry, ...prev].slice(0, MAX_FRAMES))
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [activeUri])

  /** A new document is about to load: forget its frames and the capability nonce it pinned. */
  const resetStage = () => {
    pinnedNonceRef.current = null
    setNoncePinned(false)
    setFrames([])
  }
  /** A forged frame built here and run through the same verifier; it never reaches the app. */
  const probe = (kind: ProbeKind) => {
    const nonce = pinnedNonceRef.current ?? 'unpinned'
    const base = { jsonrpc: '2.0', id: `probe-${kind}` }
    const params = { uri: activeUri, capability_nonce: nonce }
    const data =
      kind === 'method'
        ? { ...base, method: 'ui/open-window', params }
        : kind === 'nonce'
          ? { ...base, method: 'ui/message', params: { ...params, capability_nonce: `${nonce}-forged` } }
          : kind === 'uri'
            ? { ...base, method: 'ui/message', params: { ...params, uri: 'ui://weft/forged-app' } }
            : { ...base, method: 'ui/message', params: { ...params, blob: 'x'.repeat(MCP_APP_FRAME_BYTE_CAP) } }
    const check = inspectBridgeFrame(data, { uri: activeUri, pinnedNonce: pinnedNonceRef.current })
    seqRef.current += 1
    const entry: BridgeFrame = { ...check, seq: seqRef.current, at: Date.now(), probe: true }
    setFrames((prev) => [entry, ...prev].slice(0, MAX_FRAMES))
  }
  const selectApp = (app: MCPAppDescriptorDTO) => {
    if (app.id === active?.id) return
    resetStage()
    setActiveId(app.id)
    setTargetDraft('')
    setTargetId('')
  }
  const commitTarget = () => {
    const next = draftInvalid ? '' : targetDraft.trim()
    if (next === targetId) return
    resetStage()
    setTargetId(next)
  }
  const onTargetKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') commitTarget()
  }
  const reload = () => {
    resetStage()
    setReloadNonce((n) => n + 1)
  }
  const [uriPrefix, uriSuffix = ''] = active && templated ? active.uriTemplate.split('{id}') : [activeUri]

  return (
    <section
      data-testid="mcp-apps-stage"
      className="l8-ai-module space-y-4 rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--bg-surface)] p-4"
    >
      <SectionHead kicker={t('apps.kicker')} title={t('apps.title')} standfirst={t('apps.standfirst')} />
      {appsQuery.isError && (
        <PartialDataNotice
          testId="mcp-apps-error"
          body={t('common.unavailable')}
          retryLabel={t('common.retry')}
          onRetry={() => void appsQuery.refetch()}
        />
      )}
      {/* Leaf container: two index tabs from 400px (so the stage stays above the fold in a narrow
          column), four from 980px; stage and wire sit side by side from 900px, the wire needs ~320px
          for a method, clock and verdict. */}
      <div className="@container space-y-4">
        <div role="group" aria-label={t('apps.kicker')} className="grid grid-cols-1 gap-2 @min-[400px]:grid-cols-2 @min-[980px]:grid-cols-4">
          {appsQuery.isLoading && [0, 1, 2, 3].map((i) => <Skeleton key={i} shape="block" h={84} radius={12} />)}
          {!appsQuery.isLoading && apps.length === 0 && !appsQuery.isError && (
            <p className="at-caption col-span-full">{t('apps.empty')}</p>
          )}
          {apps.map((app, idx) => (
            <AppTab key={app.id} app={app} index={idx} active={app.id === active?.id} t={t} onSelect={selectApp} />
          ))}
        </div>

        {active && (
          <div className="grid grid-cols-1 gap-4 @min-[900px]:grid-cols-[minmax(0,1.55fr)_minmax(320px,1fr)]">
            <div className="v3-stage min-w-0 overflow-hidden rounded-[var(--radius-stage)]">
              <div
                data-testid="mcp-app-ribbon"
                className="v3-ribbon flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5 font-mono text-[10px] tracking-[0.04em] text-[var(--ink-2)]"
              >
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck className="h-3 w-3 shrink-0 text-[var(--ok)]" aria-hidden="true" />
                  sandbox=&quot;allow-scripts&quot;
                </span>
                <span className="inline-flex items-center gap-1">
                  <Ban className="h-3 w-3 shrink-0 text-[var(--danger)]" aria-hidden="true" />
                  {t('apps.sealNoSameOrigin')}
                </span>
                <span className="inline-flex items-center gap-1">
                  <CloudOff className="h-3 w-3 shrink-0 text-[var(--ok)]" aria-hidden="true" />
                  Zero CDN
                </span>
                <span className="ml-auto text-[var(--ink-3)]">yeisme.mcp-app.v1</span>
              </div>

              {/* The address bar: the URI template with its id slot as the one editable part. */}
              <div className="flex flex-wrap items-center gap-2 border-b border-[var(--line)] px-3 py-2">
                <div
                  role="group"
                  aria-label={t('apps.address')}
                  title={templated ? t('apps.targetHint') : undefined}
                  className="flex h-8 min-w-[220px] flex-1 items-center overflow-hidden rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--bg-surface)] pl-3 font-mono text-[11px]"
                >
                  <span className={`shrink-0 truncate ${templated ? 'text-[var(--ink-3)]' : 'text-[var(--ink)]'}`}>{uriPrefix}</span>
                  {templated && (
                    <>
                      <input
                        type="text"
                        value={targetDraft}
                        data-testid="mcp-app-target-input"
                        aria-label={t('apps.targetId')}
                        aria-invalid={draftInvalid || undefined}
                        placeholder="default"
                        onChange={(e) => setTargetDraft(e.target.value)}
                        onBlur={commitTarget}
                        onKeyDown={onTargetKey}
                        className={`weft-field at-well mx-0.5 h-6 min-w-[72px] flex-1 rounded-[6px] px-1.5 text-[var(--signal)] outline-none placeholder:text-[var(--ink-3)] ${
                          draftInvalid ? 'ring-1 ring-[var(--danger)]' : ''
                        }`}
                      />
                      {uriSuffix && <span className="shrink-0 pr-2 text-[var(--ink-3)]">{uriSuffix}</span>}
                    </>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <CopyButton text={activeUri} label={t('apps.copyUri')} testId="mcp-app-copy-uri" />
                  <Button size="xs" variant="ghost" data-testid="mcp-app-reload" onClick={reload}>
                    <RotateCw className="h-3 w-3" />
                    <span>{t('apps.reload')}</span>
                  </Button>
                </div>
              </div>

              <div className="p-3 @min-[600px]:p-4">
                <div key={`${activeUri}#${reloadNonce}`} className="v3-swap v3-mat rounded-[14px] p-2.5">
                  <iframe
                    ref={iframeRef}
                    data-testid="mcp-app-iframe"
                    title={t('apps.frameTitle', { name: active.name })}
                    src={getMcpAppPreviewUrl(activeUri)}
                    sandbox="allow-scripts"
                    referrerPolicy="no-referrer"
                    className="v3-stage-frame block h-[440px] w-full rounded-[8px] border-0 bg-[var(--bg-surface)]"
                  />
                </div>
                <div className="mt-2 flex min-w-0 items-baseline justify-between gap-3 px-1">
                  <span className="truncate text-[11px] font-medium text-[var(--ink-2)]">{active.name}</span>
                  <span className="at-folio shrink-0">{t('apps.caption', { mime: active.mimeType })}</span>
                </div>
              </div>
            </div>
            <BridgeInspector frames={frames} onClear={() => setFrames([])} onProbe={probe} canProbeNonce={noncePinned} t={t} />
          </div>
        )}
      </div>
    </section>
  )
}

/** An index tab for one app: its glyph on a key, the short name, and its URI with the id slot lit. */
function AppTab({
  app,
  index,
  active,
  t,
  onSelect,
}: {
  app: MCPAppDescriptorDTO
  index: number
  active: boolean
  t: V3InteropT
  onSelect: (app: MCPAppDescriptorDTO) => void
}) {
  const templated = app.uriTemplate.includes('{id}')
  const Icon = APP_ICON[app.id] ?? AppWindow
  return (
    <button
      type="button"
      aria-pressed={active}
      data-testid={`mcp-app-card-${app.id}`}
      onClick={() => onSelect(app)}
      style={{ '--v3-i': index } as CSSProperties}
      className={`v3-rise v3-lift flex min-w-0 cursor-pointer items-start gap-2.5 rounded-[12px] border p-2.5 text-left ${
        active ? 'v3-selected border-[var(--signal-border)] bg-[var(--bg-elevated)]' : 'at-paper border-[var(--line)] bg-[var(--bg-surface)]'
      }`}
    >
      <span data-lit={active} className="v3-keycap flex h-9 w-9 shrink-0 items-center justify-center rounded-[9px]">
        <Icon className="h-4 w-4" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1 space-y-1">
        <span className="block truncate text-[12px] font-semibold text-[var(--ink)]" title={app.name}>
          {app.name.replace(/^Weft\s+/, '')}
        </span>
        <span className="at-caption line-clamp-2">{app.description}</span>
        <span
          className="block truncate font-mono text-[10px] text-[var(--ink-3)]"
          title={`${app.uriTemplate} · ${templated ? t('apps.templated') : t('apps.fixed')}`}
        >
          {templated ? app.uriTemplate.replace('{id}', '') : app.uriTemplate}
          {templated && <span className="font-semibold text-[var(--signal)]">{'{id}'}</span>}
        </span>
      </span>
    </button>
  )
}
