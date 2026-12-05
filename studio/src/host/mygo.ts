import type { IngestAssetResponse, RepoGrantDTO } from '../api/types.gen'
import type {
  HostAdapter,
  HostCaps,
  HostEvent,
  ImportFilesOptions,
  ImportFilesResult,
  RevealTarget,
} from './types'

interface MyGoBridge {
  call: (method: string, ...args: unknown[]) => Promise<unknown>
  on?: (eventName: string, listener: (payload: unknown) => void) => () => void
}

interface MyGoGlobalScope {
  mygo?: Partial<MyGoBridge> | null
}

/**
 * Default capabilities on MyGo WebView windows prior to Host.Capabilities hydration.
 * Per MyGo v0.6.3 runtime findings (#5), StartDataDrag is native-UI-only, so
 * dragOut defaults strictly to false in WebView mode.
 */
const DEFAULT_MYGO_CAPS: HostCaps = Object.freeze({
  nativeDialogs: true,
  clipboardImage: true,
  dragOut: false,
  reveal: true,
  capsule: true,
})

function resolveBridge(scope: unknown = globalThis): MyGoBridge | null {
  if (!scope || typeof scope !== 'object') {
    return null
  }
  const candidate = (scope as MyGoGlobalScope).mygo
  if (!candidate || typeof candidate !== 'object' || typeof candidate.call !== 'function') {
    return null
  }
  return candidate as MyGoBridge
}

/**
 * Detects whether Studio is hosted inside the MyGo desktop WebView.
 * This module (src/host/mygo.ts) is the ONLY file in studio/ permitted to inspect globalThis.mygo.
 */
export function detectMygo(scope: unknown = globalThis): boolean {
  return resolveBridge(scope) !== null
}

function parseHostCaps(raw: unknown): HostCaps {
  if (!raw || typeof raw !== 'object') {
    return DEFAULT_MYGO_CAPS
  }
  const obj = raw as Record<string, unknown>
  const bool = (camel: string, snake: string, fallback: boolean): boolean => {
    if (typeof obj[camel] === 'boolean') return obj[camel] as boolean
    if (typeof obj[snake] === 'boolean') return obj[snake] as boolean
    return fallback
  }
  return Object.freeze({
    nativeDialogs: bool('nativeDialogs', 'native_dialogs', true),
    clipboardImage: bool('clipboardImage', 'clipboard_image', true),
    dragOut: bool('dragOut', 'drag_out', false),
    reveal: bool('reveal', 'reveal', true),
    capsule: bool('capsule', 'capsule', true),
  })
}

function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  } catch {
    return false
  }
}

export function sanitizeStudioRoute(route: string): string {
  const trimmed = route.trim()
  if (!trimmed) {
    return '/library'
  }
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    /[\\\r\n\0]/.test(trimmed)
  ) {
    throw new Error('Invalid studio navigation route.')
  }
  return trimmed
}

function extractHandoffRoute(payload: unknown): string | null {
  if (typeof payload === 'string') {
    try {
      return sanitizeStudioRoute(payload)
    } catch {
      return null
    }
  }
  if (!payload || typeof payload !== 'object') {
    return null
  }
  const record = payload as Record<string, unknown>
  const candidate =
    typeof record.route === 'string'
      ? record.route
      : typeof record.targetRoute === 'string'
        ? record.targetRoute
        : typeof record.target_route === 'string'
          ? record.target_route
          : ''
  if (!candidate) {
    return null
  }
  try {
    return sanitizeStudioRoute(candidate)
  } catch {
    return null
  }
}

/**
 * Creates the MyGo desktop HostAdapter bound to the 11-method Go Host facade:
 * Capabilities, PickRepository, ImportFiles, PasteClipboardToVault, CopyText,
 * CopyAsset, DragAssetOut, RevealAsset, OpenExternal, ToggleCapsule, OpenMain.
 *
 * Security invariants:
 * - Never touches host absolute paths (opaque IDs and repo grants only).
 * - Never subscribes to file drop events in JS (handled strictly in Go).
 */
export function createMygoHost(scope: unknown = globalThis): HostAdapter {
  const bridge = resolveBridge(scope)
  if (!bridge) {
    throw new Error('MyGo host bridge is unavailable in this environment.')
  }

  let currentCaps: HostCaps = DEFAULT_MYGO_CAPS

  const callHost = <T>(method: string, ...args: unknown[]): Promise<T> =>
    bridge.call(`Host.${method}`, ...args) as Promise<T>

  const adapter: HostAdapter = {
    kind: 'mygo',

    get caps(): HostCaps {
      return currentCaps
    },

    async refreshCapabilities(): Promise<HostCaps> {
      try {
        const raw = await callHost<unknown>('Capabilities')
        currentCaps = parseHostCaps(raw)
      } catch {
        currentCaps = DEFAULT_MYGO_CAPS
      }
      return currentCaps
    },

    async pickRepository(): Promise<RepoGrantDTO | null> {
      const res = await callHost<RepoGrantDTO | null>('PickRepository')
      if (!res || typeof res.repo_id !== 'string' || !res.repo_id) {
        return null
      }
      return {
        repo_id: res.repo_id,
        display_label: res.display_label || res.repo_id,
      }
    },

    async importFiles(opts?: ImportFilesOptions): Promise<ImportFilesResult | null> {
      const res = await callHost<ImportFilesResult | null>('ImportFiles', opts ?? {})
      return res ?? null
    },

    async pasteToVault(): Promise<IngestAssetResponse | null> {
      const res = await callHost<IngestAssetResponse | null>('PasteClipboardToVault')
      return res ?? null
    },

    async copyText(text: string): Promise<void> {
      await callHost<void>('CopyText', text)
    },

    async copyAsset(assetId: string): Promise<void> {
      await callHost<void>('CopyAsset', assetId)
    },

    async dragAssetOut(assetId: string): Promise<void> {
      await callHost<void>('DragAssetOut', assetId)
    },

    async reveal(target: RevealTarget): Promise<void> {
      if (target.kind === 'asset') {
        await callHost<void>('RevealAsset', target.assetId)
        return
      }
      throw new Error('Only asset reveal is supported by desktop host.')
    },

    async openExternal(url: string): Promise<void> {
      if (!isSafeExternalUrl(url)) {
        throw new Error('Only http:// and https:// external URLs are allowed.')
      }
      await callHost<void>('OpenExternal', url)
    },

    async toggleCapsule(): Promise<boolean> {
      const visible = await callHost<boolean>('ToggleCapsule')
      return Boolean(visible)
    },

    async openMain(route: string): Promise<void> {
      const clean = sanitizeStudioRoute(route)
      await callHost<void>('OpenMain', clean)
    },

    onHostEvent(cb: (e: HostEvent) => void): () => void {
      if (typeof bridge.on !== 'function') {
        return () => {}
      }

      const handleHandoff = (payload: unknown) => {
        const route = extractHandoffRoute(payload)
        if (route) {
          cb({ type: 'capsule.handoff', route })
        }
      }

      const handleHostState = (payload: unknown) => {
        const record = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
        const online = typeof record.online === 'boolean' ? record.online : true
        cb({ type: 'host.state', online })
      }

      const unsubs = [
        bridge.on('capsule.handoff', handleHandoff),
        bridge.on('CapsuleHandoff', handleHandoff),
        bridge.on('host.state', handleHostState),
        bridge.on('HostState', handleHostState),
      ]

      return () => {
        for (const off of unsubs) {
          if (typeof off === 'function') {
            off()
          }
        }
      }
    },
  }

  return adapter
}
