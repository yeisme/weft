import { request } from '../api/client'
import type { IngestAssetResponse } from '../api/types.gen'
import type { HostAdapter, HostCaps, HostEvent, ImportFilesOptions } from './types'

const BROWSER_CAPS: HostCaps = Object.freeze({
  nativeDialogs: false,
  clipboardImage: false,
  dragOut: false,
  reveal: false,
  capsule: false,
})

async function fallbackCopyText(text: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text)
    return
  }
  if (typeof document === 'undefined') {
    return
  }
  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.setAttribute('readonly', '')
  textarea.style.position = 'fixed'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)
  textarea.select()
  try {
    document.execCommand('copy')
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
    if (file.type.startsWith('image/')) {
      return file
    }
  }
  return null
}

export function createBrowserHost(): HostAdapter {
  return {
    kind: 'browser',
    caps: BROWSER_CAPS,

    async refreshCapabilities() {
      return BROWSER_CAPS
    },

    async pickRepository() {
      // Browser mode uses NewRepoModal with allowlisted root_alias + rel_subdir.
      return null
    },

    async importFiles(_opts?: ImportFilesOptions) {
      // Browser mode uses IngestDrop file input / drag-and-drop multipart upload.
      return null
    },

    async pasteToVault(e?: ClipboardEvent) {
      const file = extractClipboardImage(e)
      if (!file) {
        return null
      }
      const form = new FormData()
      // Append metadata parts before `file` for streaming multipart ingest.
      form.append('source_label', 'clipboard')
      form.append('kind', 'reference')
      form.append('file', file, file.name || 'clipboard.png')
      return request<IngestAssetResponse>('/api/v1/vault/assets:ingest', {
        method: 'POST',
        body: form,
      })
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
