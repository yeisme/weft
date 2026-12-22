import type { IngestAssetResponse } from '../api/types.gen'
import type {
  CapsuleMode,
  CapsuleStatePayload,
  CaptureRegionOptions,
  CaptureRegionResult,
  ClipboardContentKind,
  ClipboardInspection,
  DeepLinkCapturePayload,
  HostAdapter,
  HostCaps,
  HostEvent,
  ImportFilesOptions,
  ImportFilesResult,
  RevealTarget,
  ScreenFreezeResult,
} from './types'

interface MyGoBridge {
  call: (method: string, ...args: unknown[]) => Promise<unknown>
  on?: (eventName: string, listener: (payload: unknown) => void) => () => void
}

interface MyGoGlobalScope {
  mygo?: Partial<MyGoBridge> | null
}

const DEFAULT_MYGO_CAPS: HostCaps = Object.freeze({
  nativeDialogs: true,
  clipboardImage: true,
  dragOut: false,
  reveal: true,
  capsule: true,
  nativeCapture: true,
  screenEyedropper: true,
})

const VALID_CLIPBOARD_KINDS = new Set<ClipboardContentKind>([
  'empty',
  'files',
  'image',
  'color',
  'url',
  'code',
  'text',
])

const VALID_CAPSULE_MODES = new Set<CapsuleMode>(['search', 'drop', 'recent', 'close-loupe'])

function resolveBridge(scope: unknown = globalThis): MyGoBridge | null {
  if (!scope || typeof scope !== 'object') return null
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
  if (!raw || typeof raw !== 'object') return DEFAULT_MYGO_CAPS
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
    nativeCapture: bool('nativeCapture', 'native_capture', true),
    screenEyedropper: bool('screenEyedropper', 'screen_eyedropper', true),
  })
}

function parseCaptureRegionResult(raw: unknown): CaptureRegionResult {
  if (!raw || typeof raw !== 'object') return { cancelled: true }
  const obj = raw as Record<string, unknown>
  return {
    cancelled: Boolean(obj.cancelled),
    unsupported: Boolean(obj.unsupported),
    asset: (obj.asset as IngestAssetResponse | null | undefined) ?? null,
  }
}

function parseScreenFreezeResult(raw: unknown): ScreenFreezeResult {
  if (!raw || typeof raw !== 'object') return { cancelled: true }
  const obj = raw as Record<string, unknown>
  const dataUrl =
    typeof obj.dataUrl === 'string'
      ? obj.dataUrl
      : typeof obj.data_url === 'string'
        ? obj.data_url
        : undefined
  return {
    cancelled: Boolean(obj.cancelled),
    unsupported: Boolean(obj.unsupported),
    overlayOpened: Boolean(obj.overlayOpened ?? obj.overlay_opened),
    dataUrl,
    width: typeof obj.width === 'number' ? obj.width : undefined,
    height: typeof obj.height === 'number' ? obj.height : undefined,
  }
}

function parseClipboardInspection(raw: unknown): ClipboardInspection {
  if (!raw || typeof raw !== 'object') return { kind: 'empty' }
  const obj = raw as Record<string, unknown>
  const rawKind = typeof obj.kind === 'string' ? (obj.kind as ClipboardContentKind) : 'empty'
  const kind: ClipboardContentKind = VALID_CLIPBOARD_KINDS.has(rawKind) ? rawKind : 'empty'
  return {
    kind,
    preview: typeof obj.preview === 'string' ? obj.preview : undefined,
    content: typeof obj.content === 'string' ? obj.content : undefined,
    url: typeof obj.url === 'string' ? obj.url : undefined,
    colorHex:
      typeof obj.colorHex === 'string'
        ? obj.colorHex
        : typeof obj.color_hex === 'string'
          ? obj.color_hex
          : undefined,
    colorRaw:
      typeof obj.colorRaw === 'string'
        ? obj.colorRaw
        : typeof obj.color_raw === 'string'
          ? obj.color_raw
          : undefined,
    language: typeof obj.language === 'string' ? obj.language : undefined,
    fileCount:
      typeof obj.fileCount === 'number'
        ? obj.fileCount
        : typeof obj.file_count === 'number'
          ? obj.file_count
          : undefined,
    byteLength:
      typeof obj.byteLength === 'number'
        ? obj.byteLength
        : typeof obj.byte_length === 'number'
          ? obj.byte_length
          : undefined,
  }
}

function parseCapsuleState(raw: unknown, fallbackMode: CapsuleMode = 'search'): CapsuleStatePayload {
  if (!raw || typeof raw !== 'object') {
    return { mode: fallbackMode, pinned: false, visible: true }
  }
  const obj = raw as Record<string, unknown>
  const modeRaw = typeof obj.mode === 'string' ? (obj.mode as CapsuleMode) : fallbackMode
  return {
    mode: VALID_CAPSULE_MODES.has(modeRaw) ? modeRaw : fallbackMode,
    pinned: Boolean(obj.pinned),
    visible: typeof obj.visible === 'boolean' ? obj.visible : true,
  }
}

function parseDeepLinkCapture(raw: unknown): DeepLinkCapturePayload | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>
  if (obj.kind !== 'thought' && obj.kind !== 'url') return null
  return {
    kind: obj.kind,
    text: typeof obj.text === 'string' ? obj.text : undefined,
    url: typeof obj.url === 'string' ? obj.url : undefined,
    title: typeof obj.title === 'string' ? obj.title : undefined,
    tags: Array.isArray(obj.tags) ? obj.tags.filter((t): t is string => typeof t === 'string') : undefined,
    collectionId:
      typeof obj.collectionId === 'string'
        ? obj.collectionId
        : typeof obj.collection_id === 'string'
          ? obj.collection_id
          : undefined,
  }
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
  if (!trimmed) return '/library'
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || /[\\\r\n\0]/.test(trimmed)) {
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
  if (!payload || typeof payload !== 'object') return null
  const record = payload as Record<string, unknown>
  const candidate =
    typeof record.route === 'string'
      ? record.route
      : typeof record.targetRoute === 'string'
        ? record.targetRoute
        : typeof record.target_route === 'string'
          ? record.target_route
          : ''
  if (!candidate) return null
  try {
    return sanitizeStudioRoute(candidate)
  } catch {
    return null
  }
}

/**
 * Creates the MyGo desktop HostAdapter bound to the vetted Go Host facade.
 */
export function createMygoHost(scope: unknown = globalThis): HostAdapter {
  const bridge = resolveBridge(scope)
  if (!bridge) {
    throw new Error('MyGo host bridge is unavailable in this environment.')
  }

  let currentCaps: HostCaps = DEFAULT_MYGO_CAPS

  const callHost = <T>(method: string, ...args: unknown[]): Promise<T> =>
    bridge.call(`Host.${method}`, ...args) as Promise<T>

  return {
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

    async importFiles(opts?: ImportFilesOptions): Promise<ImportFilesResult | null> {
      const res = await callHost<ImportFilesResult | null>('ImportFiles', opts ?? {})
      return res ?? null
    },

    async pasteToVault(): Promise<IngestAssetResponse | null> {
      const res = await callHost<IngestAssetResponse | null>('PasteClipboardToVault')
      return res ?? null
    },

    async captureRegion(opts?: CaptureRegionOptions): Promise<CaptureRegionResult> {
      const raw = await callHost<unknown>('CaptureRegion', opts ?? {})
      return parseCaptureRegionResult(raw)
    },

    async startScreenEyedropper(): Promise<ScreenFreezeResult> {
      const raw = await callHost<unknown>('StartScreenEyedropper')
      return parseScreenFreezeResult(raw)
    },

    async inspectClipboard(): Promise<ClipboardInspection> {
      const raw = await callHost<unknown>('InspectClipboard')
      return parseClipboardInspection(raw)
    },

    async setCapsuleMode(mode: CapsuleMode): Promise<CapsuleStatePayload> {
      if (!VALID_CAPSULE_MODES.has(mode)) {
        throw new Error(`Unsupported capsule mode: ${mode}`)
      }
      const raw = await callHost<unknown>('SetCapsuleMode', mode)
      return parseCapsuleState(raw, mode)
    },

    async setCapsulePinned(pinned: boolean): Promise<boolean> {
      const res = await callHost<boolean>('SetCapsulePinned', Boolean(pinned))
      return Boolean(res)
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
      await callHost<void>('RevealAsset', target.assetId)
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

    async getRuntimeMode(): Promise<string> {
      return callHost<string>('GetRuntimeMode')
    },

    async setServerTarget(
      mode: 'embedded' | 'headless',
      endpoint: string,
      label: string,
      token: string,
    ): Promise<unknown> {
      return callHost<unknown>('SetServerTarget', mode, endpoint, label, token)
    },

    onHostEvent(cb: (e: HostEvent) => void): () => void {
      if (typeof bridge.on !== 'function') return () => {}
      const handleHandoff = (payload: unknown) => {
        const route = extractHandoffRoute(payload)
        if (route) cb({ type: 'capsule.handoff', route })
      }
      const handleHostState = (payload: unknown) => {
        const record =
          payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
        const online = typeof record.online === 'boolean' ? record.online : true
        cb({ type: 'host.state', online })
      }
      const handleCapsuleState = (payload: unknown) => {
        cb({ type: 'capsule.state', state: parseCapsuleState(payload) })
      }
      const handleCapsuleCaptured = (payload: unknown) => {
        if (!payload || typeof payload !== 'object') return
        const rec = payload as Record<string, unknown>
        const assetId =
          typeof rec.assetId === 'string'
            ? rec.assetId
            : typeof rec.asset_id === 'string'
              ? rec.asset_id
              : ''
        if (!assetId) return
        const sourceLabel =
          typeof rec.sourceLabel === 'string'
            ? rec.sourceLabel
            : typeof rec.source_label === 'string'
              ? rec.source_label
              : ''
        cb({ type: 'capsule.captured', assetId, sourceLabel })
      }
      const handleLoupeReady = (payload: unknown) => {
        const frame = parseScreenFreezeResult(payload)
        if (frame.dataUrl) {
          cb({ type: 'capsule.loupe_ready', frame })
        }
      }
      const handleDeepLinkCapture = (payload: unknown) => {
        const capture = parseDeepLinkCapture(payload)
        if (capture) {
          cb({ type: 'capsule.deeplink_capture', capture })
        }
      }

      const unsubs = [
        bridge.on('capsule.handoff', handleHandoff),
        bridge.on('CapsuleHandoff', handleHandoff),
        bridge.on('host.state', handleHostState),
        bridge.on('HostState', handleHostState),
        bridge.on('capsule.state', handleCapsuleState),
        bridge.on('capsule.captured', handleCapsuleCaptured),
        bridge.on('capsule.loupe_ready', handleLoupeReady),
        bridge.on('capsule.deeplink_capture', handleDeepLinkCapture),
      ]
      return () => {
        for (const off of unsubs) {
          if (typeof off === 'function') off()
        }
      }
    },
  }
}
