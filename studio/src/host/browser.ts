import { request } from '../api/client'
import type { IngestAssetResponse } from '../api/types.gen'
import type {
  CapsuleMode,
  CaptureRegionOptions,
  ClipboardInspection,
  HostAdapter,
  HostCaps,
  HostEvent,
  ImportFilesOptions,
} from './types'

const BROWSER_CAPS: HostCaps = Object.freeze({
  nativeDialogs: false,
  clipboardImage: false,
  dragOut: false,
  reveal: false,
  capsule: false,
  nativeCapture: false,
  screenEyedropper: false,
})

const HEX_COLOR_RE = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i
const OKLCH_RE = /^oklch\([^)]+\)$/i
const RGB_RE = /^rgba?\(\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})/i

interface BrowserEyeDropper {
  open: () => Promise<{ sRGBHex: string }>
}

async function fallbackCopyText(text: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text)
    return
  }
  if (typeof document === 'undefined') {
    throw new Error('Clipboard access is unavailable in this runtime.')
  }
  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.setAttribute('readonly', '')
  textarea.style.position = 'fixed'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)
  textarea.select()
  try {
    if (!document.execCommand('copy')) {
      throw new Error('Clipboard access was denied by the browser.')
    }
  } finally {
    document.body.removeChild(textarea)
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

function normalizeBrowserHex(raw: string): string | undefined {
  const m = HEX_COLOR_RE.exec(raw)
  if (m) {
    const d = m[1].toLowerCase()
    if (d.length === 3 || d.length === 4) {
      return `#${d[0]}${d[0]}${d[1]}${d[1]}${d[2]}${d[2]}`
    }
    return `#${d.slice(0, 6)}`
  }
  const rm = RGB_RE.exec(raw)
  if (rm) {
    const [r, g, b] = [Number(rm[1]), Number(rm[2]), Number(rm[3])]
    if (r <= 255 && g <= 255 && b <= 255) {
      const h = (n: number) => n.toString(16).padStart(2, '0')
      return `#${h(r)}${h(g)}${h(b)}`
    }
  }
  return undefined
}

function classifyBrowserClipboardText(raw: string): ClipboardInspection {
  const trimmed = raw.trim()
  if (!trimmed) return { kind: 'empty' }
  if (trimmed.length <= 64 && !/[\r\n]/.test(trimmed)) {
    const hex = normalizeBrowserHex(trimmed)
    if (hex || OKLCH_RE.test(trimmed)) {
      return {
        kind: 'color',
        colorHex: hex,
        colorRaw: trimmed,
        preview: trimmed,
        byteLength: trimmed.length,
      }
    }
  }
  if (trimmed.length <= 2048 && !/\s/.test(trimmed) && isSafeExternalUrl(trimmed)) {
    try {
      const parsed = new URL(trimmed)
      return {
        kind: 'url',
        url: parsed.toString(),
        preview: `${parsed.hostname}${parsed.pathname === '/' ? '' : parsed.pathname}`.slice(0, 96),
        byteLength: trimmed.length,
      }
    } catch {
      // fall through
    }
  }
  if (
    trimmed.startsWith('```') ||
    /(?:^|\n)\s*(?:import |export |const |function |func |def |class |SELECT )/m.test(trimmed)
  ) {
    return {
      kind: 'code',
      language: 'code',
      preview: trimmed.split('\n')[0]?.trim().slice(0, 100),
      content: trimmed.slice(0, 16384),
      byteLength: trimmed.length,
    }
  }
  return {
    kind: 'text',
    preview: trimmed.replace(/\s+/g, ' ').slice(0, 120),
    content: trimmed.slice(0, 16384),
    byteLength: trimmed.length,
  }
}

function extractClipboardImage(event?: ClipboardEvent): File | null {
  const dt = event?.clipboardData
  if (!dt) return null
  for (const item of Array.from(dt.items ?? [])) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const file = item.getAsFile()
      if (file) return file
    }
  }
  for (const file of Array.from(dt.files ?? [])) {
    if (file.type.startsWith('image/')) return file
  }
  return null
}

export function createBrowserHost(): HostAdapter {
  let capsuleMode: CapsuleMode = 'search'
  let capsulePinned = false

  return {
    kind: 'browser',
    caps: BROWSER_CAPS,

    async refreshCapabilities() {
      return BROWSER_CAPS
    },

    async importFiles(_opts?: ImportFilesOptions) {
      return null
    },

    async pasteToVault(e?: ClipboardEvent) {
      const file = extractClipboardImage(e)
      if (!file) return null
      const form = new FormData()
      form.append('source_label', 'clipboard')
      form.append('stage', 'spark')
      form.append('file', file, file.name || 'clipboard.png')
      return request<IngestAssetResponse>('/api/v1/vault/assets:ingest', {
        method: 'POST',
        body: form,
      })
    },

    async captureRegion(_opts?: CaptureRegionOptions) {
      return { cancelled: false, unsupported: true, asset: null }
    },

    async startScreenEyedropper() {
      const EyeDropperCtor =
        typeof window !== 'undefined'
          ? (window as unknown as { EyeDropper?: new () => BrowserEyeDropper }).EyeDropper
          : undefined
      if (typeof EyeDropperCtor === 'function') {
        try {
          const picked = await new EyeDropperCtor().open()
          return { cancelled: false, pickedHex: picked.sRGBHex }
        } catch {
          return { cancelled: true }
        }
      }
      return { cancelled: false, unsupported: true }
    },

    async inspectClipboard() {
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
          const text = await navigator.clipboard.readText()
          return classifyBrowserClipboardText(text)
        }
      } catch {
        // Browser clipboard read permission denied or unavailable.
      }
      return { kind: 'empty' }
    },

    async setCapsuleMode(mode: CapsuleMode) {
      if (mode !== 'close-loupe') {
        capsuleMode = mode
      }
      return { mode: capsuleMode, pinned: capsulePinned, visible: true }
    },

    async setCapsulePinned(pinned: boolean) {
      capsulePinned = Boolean(pinned)
      return capsulePinned
    },

    async copyText(text: string) {
      await fallbackCopyText(text)
    },

    async copyAsset(_assetId: string) {
      throw new Error('Asset clipboard copy requires desktop host (MyGo).')
    },

    async openExternal(url: string) {
      if (!isSafeExternalUrl(url)) {
        throw new Error('Only http:// and https:// external URLs are allowed.')
      }
      if (typeof window !== 'undefined') {
        window.open(url, '_blank', 'noopener,noreferrer')
      }
    },

    async toggleCapsule() {
      return false
    },

    async openMain(route: string) {
      const clean = route.trim()
      if (!clean.startsWith('/') || clean.startsWith('//') || /[\\\r\n\0]/.test(clean)) {
        throw new Error('Invalid studio navigation route.')
      }
      if (typeof window !== 'undefined') {
        window.location.assign(clean)
      }
    },

    onHostEvent(_cb: (e: HostEvent) => void) {
      return () => {}
    },
  }
}
