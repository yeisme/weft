import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, RotateCw } from 'lucide-react'
import { getMcpAppPreviewUrl, listMcpApps, v3InteropQueryKeys } from '../../api/endpoints/v3Interop'
import { Kinds } from '../../components/page/PageBar'
import { Part, Say } from '../../components/page/Part'
import { Skeleton } from '../../components/ui/Skeleton'
import { useI18n } from '../../i18n'
import { useV3InteropT } from '../../i18n/v3InteropCopy'
import { sayMcpApp } from './mcpAppWords'
import { BridgeInspector, type BridgeFrame, type ProbeKind } from './McpBridgeInspector'
import { CopyButton } from './V3Primitives'
import { inspectBridgeFrame, isValidMcpAppTarget, MCP_APP_FRAME_BYTE_CAP, resolveMcpAppUri } from './v3InteropModel'
import './connectPages.css'

const MAX_FRAMES = 50

/**
 * The MCP Apps as a tool would show them: one at a time in a `sandbox="allow-scripts"` iframe (never
 * `allow-same-origin`). Only messages whose `event.source` is that iframe's window are read, and each is
 * checked by `inspectBridgeFrame`.
 */
export function McpAppsSandboxStage() {
  const t = useV3InteropT()
  const zh = useI18n().locale === 'zh-CN'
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
  const selectApp = (id: string) => {
    resetStage()
    setActiveId(id)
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
    <div data-testid="mcp-apps-stage">
      <Part name={zh ? '应用' : 'Apps'} note={zh ? '别的工具里能打开的小页面，在这里照样子看。' : 'Small pages that other tools can open, shown here as they do.'}>
        {appsQuery.isError && (
          <Say tone="bad" role="status" testId="mcp-apps-error" icon={<AlertTriangle size={15} aria-hidden="true" />}>
            <span>{t('common.unavailable')}</span>
            <button type="button" className="weft-tool" onClick={() => void appsQuery.refetch()}>{t('common.retry')}</button>
          </Say>
        )}
        {appsQuery.isLoading && <div className="py-3" aria-busy="true"><Skeleton shape="line" lines={3} h={12} /></div>}
        {appsQuery.isSuccess && apps.length === 0 && <p className="weft-part-none">{t('apps.empty')}</p>}
        {active && (
          <>
            <div className="weft-subtabs">
              <Kinds label={zh ? '看哪一个' : 'Which app'} value={active.id} onChange={selectApp}
                options={apps.map((app) => ({ value: app.id, label: sayMcpApp(app, zh).name, testId: `mcp-app-card-${app.id}` }))} />
            </div>
            <p className="weft-fine pt-2">{sayMcpApp(active, zh).about}</p>
            <div className="weft-path-bar">
              <div role="group" aria-label={t('apps.address')} title={templated ? t('apps.targetHint') : undefined} className="weft-path">
                <span>{uriPrefix}</span>
                {templated && (
                  <>
                    <input type="text" value={targetDraft} data-testid="mcp-app-target-input" aria-label={t('apps.targetId')} aria-invalid={draftInvalid || undefined} placeholder="default"
                      onChange={(e) => setTargetDraft(e.target.value)} onBlur={commitTarget} onKeyDown={onTargetKey} />
                    {uriSuffix && <span>{uriSuffix}</span>}
                  </>
                )}
              </div>
              <div className="flex items-center gap-1">
                <CopyButton text={activeUri} label={t('apps.copyUri')} testId="mcp-app-copy-uri" />
                <button type="button" className="weft-tool" data-testid="mcp-app-reload" onClick={reload}><RotateCw size={14} /><span>{t('apps.reload')}</span></button>
              </div>
            </div>
            <div key={`${activeUri}#${reloadNonce}`} className="weft-app-window">
              <iframe ref={iframeRef} data-testid="mcp-app-iframe" title={t('apps.frameTitle', { name: active.name })} src={getMcpAppPreviewUrl(activeUri)} sandbox="allow-scripts" referrerPolicy="no-referrer" />
            </div>
            <p className="weft-app-facts" data-testid="mcp-app-ribbon">
              <span>{zh ? '关在沙箱里（sandbox="allow-scripts"）：碰不到这个页面，也不从网上加载东西。' : 'Sandboxed (sandbox="allow-scripts"): it cannot touch this page and loads nothing from the web.'}</span>
              <span className="font-mono">{active.mimeType}</span>
            </p>
            <BridgeInspector frames={frames} onClear={() => setFrames([])} onProbe={probe} canProbeNonce={noncePinned} t={t} />
          </>
        )}
      </Part>
    </div>
  )
}
