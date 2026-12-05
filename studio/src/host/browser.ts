import type { HostAdapter, HostCaps, HostEvent } from './types'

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

export function createBrowserHost(): HostAdapter {
  return {
    kind: 'browser',
    caps: BROWSER_CAPS,

    async pickRepository() {
      // Browser mode uses NewRepoModal with allowlisted root_alias + rel_subdir.
      return null
    },

    async importFiles() {
      // Vault ingest arrives in M2.
      return null
    },

    async pasteToVault() {
      // Vault clipboard ingest arrives in M2.
      return null
    },

    async copyText(text: string) {
      await fallbackCopyText(text)
    },

    async copyAsset(_assetId: string) {
      throw new Error('Asset clipboard copy requires desktop host (M2).')
    },

    async openExternal(url: string) {
      if (!isSafeExternalUrl(url)) {
        throw new Error('Only http:// and https:// external URLs are allowed.')
      }
      if (typeof window !== 'undefined') {
        window.open(url, '_blank', 'noopener,noreferrer')
      }
    },

    onHostEvent(_cb: (e: HostEvent) => void) {
      return () => {}
    },
  }
}
