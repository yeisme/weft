import { useCallback, useEffect, useState } from 'react'
import type { KeyboardEvent } from 'react'
import type { AssetDTO, ListAssetsResponse } from '../../api/types.gen'
import type {
  ClipboardInspection,
  DeepLinkCapturePayload,
  HostAdapter,
  ScreenFreezeResult,
} from '../../host'
import {
  capsuleAuthHeaders,
  confirmDeepLinkCapture,
  postThoughtCapture,
  saveSmartClipboardItem,
} from './capsuleCaptureApi'
import type { CapsuleTab } from './CapsuleHeader'

export function useCapsuleController(adapter: HostAdapter, isStandaloneLoupe: boolean) {
  const [tab, setTab] = useState<CapsuleTab>('search')
  const [pinned, setPinned] = useState(false)
  const [query, setQuery] = useState('')
  const [focused, setFocused] = useState(false)
  const [results, setResults] = useState<{ query: string; items: AssetDTO[]; failed: boolean }>()
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [reloadSeq, setReloadSeq] = useState(0)
  const [clipSeq, setClipSeq] = useState(0)
  const [clipHint, setClipHint] = useState<ClipboardInspection | null>(null)
  const [clipDismissed, setClipDismissed] = useState(false)
  const [loupeFrame, setLoupeFrame] = useState<ScreenFreezeResult | null>(null)
  const [pendingDeepLink, setPendingDeepLink] = useState<DeepLinkCapturePayload | null>(null)

  const trimmed = query.trim()
  // Enter only acts on results for the current query, even on a slow connection.
  const current = results?.query === trimmed ? results : undefined
  const items = current?.items ?? []
  const searchState = !current ? 'pending' as const : current.failed ? 'error' as const : 'ready' as const
  const expanded =
    tab !== 'search' || focused || trimmed.length > 0 || pendingDeepLink !== null
  const safeIndex = items.length > 0 ? Math.min(selectedIndex, items.length - 1) : 0

  useEffect(() => {
    if (!statusMessage) return
    const timer = setTimeout(() => setStatusMessage(null), 2400)
    return () => clearTimeout(timer)
  }, [statusMessage])

  useEffect(() => {
    if (isStandaloneLoupe || !adapter.inspectClipboard) return
    let active = true
    void adapter
      .inspectClipboard()
      .then((info) => {
        if (!active) return
        if (info && info.kind !== 'empty') {
          setClipHint(info)
          setClipDismissed(false)
        } else {
          setClipHint(null)
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [adapter, clipSeq, isStandaloneLoupe])

  useEffect(() => {
    return adapter.onHostEvent((evt) => {
      if (evt.type === 'capsule.state') {
        if (evt.state.mode === 'search' || evt.state.mode === 'drop' || evt.state.mode === 'recent') {
          setTab(evt.state.mode)
        }
        setPinned(evt.state.pinned)
        if (evt.state.visible) setClipSeq((n) => n + 1)
      } else if (evt.type === 'capsule.captured') {
        setReloadSeq((n) => n + 1)
        setStatusMessage(`Captured ${evt.assetId}`)
      } else if (evt.type === 'capsule.loupe_ready') {
        setLoupeFrame(evt.frame)
      } else if (evt.type === 'capsule.deeplink_capture') {
        setTab('search')
        setPendingDeepLink(evt.capture)
      }
    })
  }, [adapter])

  useEffect(() => {
    if (isStandaloneLoupe || tab !== 'search' || !expanded) return
    const controller = new AbortController()
    const sp = new URLSearchParams({ limit: '8' })
    if (trimmed) sp.set('q', trimmed)

    void fetch(`/api/v1/vault/assets?${sp.toString()}`, {
      credentials: 'same-origin',
      headers: capsuleAuthHeaders({ Accept: 'application/json' }),
      signal: controller.signal,
    })
      .then((res) => {
        if (!res.ok) throw new Error('Search unavailable')
        return res.json() as Promise<ListAssetsResponse>
      })
      .then((data) => {
        if (!controller.signal.aborted) setResults({ query: trimmed, items: data.items ?? [], failed: false })
      })
      .catch(() => {
        if (!controller.signal.aborted) setResults({ query: trimmed, items: [], failed: true })
      })
    return () => controller.abort()
  }, [expanded, isStandaloneLoupe, reloadSeq, tab, trimmed])

  const handlePaste = useCallback(
    async (e?: ClipboardEvent) => {
      try {
        const res = await adapter.pasteToVault(e)
        if (!res) {
          setStatusMessage('No clipboard image')
          return
        }
        setReloadSeq((n) => n + 1)
        setStatusMessage(`Captured ${res.asset.id}`)
      } catch {
        setStatusMessage('Paste failed')
      }
    },
    [adapter],
  )

  useEffect(() => {
    if (isStandaloneLoupe) return
    const onPaste = (e: ClipboardEvent) => {
      const hasImage = Array.from(e.clipboardData?.files ?? []).some((f) => f.type.startsWith('image/'))
      if (adapter.kind === 'mygo' || hasImage) {
        e.preventDefault()
        void handlePaste(e)
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [adapter.kind, handlePaste, isStandaloneLoupe])

  const handleSwitchTab = async (next: CapsuleTab) => {
    setTab(next)
    if (next === 'search') setClipSeq((n) => n + 1)
    try {
      await adapter.setCapsuleMode?.(next)
    } catch {
      // Ignore host resize error in browser mode.
    }
  }

  const handleTogglePin = async () => {
    const next = !pinned
    setPinned(next)
    try {
      const confirmed = await adapter.setCapsulePinned?.(next)
      if (typeof confirmed === 'boolean') setPinned(confirmed)
      setStatusMessage(next ? 'Pinned to corner' : 'Unpinned')
    } catch {
      setStatusMessage('Pin toggle failed')
    }
  }

  const handleCaptureRegion = async () => {
    if (!adapter.captureRegion) {
      setStatusMessage('Region capture requires Desktop')
      return
    }
    try {
      const res = await adapter.captureRegion({ stage: 'spark' })
      if (res.cancelled) setStatusMessage('Screenshot cancelled')
      else if (res.unsupported) setStatusMessage('Use clipboard screenshot on this OS')
      else if (res.asset?.asset.id) {
        setReloadSeq((n) => n + 1)
        setStatusMessage(`Shot ${res.asset.asset.id}`)
      }
    } catch {
      setStatusMessage('Screenshot failed')
    }
  }

  const handleStartEyedropper = async () => {
    if (!adapter.startScreenEyedropper) {
      setStatusMessage('Eyedropper requires Desktop')
      return
    }
    try {
      const res = await adapter.startScreenEyedropper()
      if (res.cancelled) setStatusMessage('Eyedropper cancelled')
      else if (res.unsupported) setStatusMessage('Eyedropper unavailable on this OS')
      else if (res.pickedHex) {
        await adapter.copyText(res.pickedHex)
        setStatusMessage(`Copied ${res.pickedHex}`)
      } else if (!res.overlayOpened && res.dataUrl) {
        setLoupeFrame(res)
      }
    } catch {
      setStatusMessage('Eyedropper failed')
    }
  }

  const handleCloseLoupe = useCallback(() => {
    setLoupeFrame(null)
    void adapter.setCapsuleMode?.('close-loupe')
  }, [adapter])

  const handleCaptureThought = async () => {
    if (!trimmed) return
    try {
      await postThoughtCapture(trimmed)
      setQuery('')
      setReloadSeq((n) => n + 1)
      setStatusMessage('Saved Spark')
    } catch {
      setStatusMessage('Capture failed')
    }
  }

  const handleSaveClipboard = async (info: ClipboardInspection) => {
    try {
      const msg = await saveSmartClipboardItem(info, () => handlePaste())
      setReloadSeq((n) => n + 1)
      setClipDismissed(true)
      setStatusMessage(msg)
    } catch {
      setStatusMessage('Quick save failed')
    }
  }

  const handleConfirmDeepLink = async () => {
    if (!pendingDeepLink) return
    const dl = pendingDeepLink
    setPendingDeepLink(null)
    try {
      const msg = await confirmDeepLinkCapture(dl)
      setReloadSeq((n) => n + 1)
      setStatusMessage(msg)
    } catch {
      setStatusMessage('Deep-link capture failed')
    }
  }

  const handleCopyRef = async (asset: AssetDTO) => {
    await adapter.copyText(`weft://asset/${asset.id}`)
    setStatusMessage('Copied weft:// ref')
  }

  const handleCopyAssetImage = async (assetId: string) => {
    try {
      await adapter.copyAsset(assetId)
      setStatusMessage(`Copied ${assetId}`)
    } catch {
      setStatusMessage('Copy image failed')
    }
  }

  const handleOpenMain = async (route: string) => {
    if (adapter.openMain) {
      await adapter.openMain(route)
      setStatusMessage('Opened in Weft')
    }
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'v') {
      if (adapter.kind === 'mygo') {
        e.preventDefault()
        void handlePaste()
      }
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setSelectedIndex((i) => (items.length ? (i + 1) % items.length : 0))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setSelectedIndex((i) => (items.length ? (i - 1 + items.length) % items.length : 0))
    } else if (e.key === 'Enter' && e.shiftKey && trimmed) {
      e.preventDefault()
      void handleCaptureThought()
    } else if (e.key === 'Enter' && items[safeIndex]) {
      e.preventDefault()
      void handleCopyRef(items[safeIndex])
    } else if (e.key === 'Escape') {
      e.preventDefault()
      if (query) {
        setQuery('')
        setSelectedIndex(0)
      } else {
        setFocused(false)
        void adapter.toggleCapsule?.()
      }
    }
  }

  return {
    tab,
    pinned,
    query,
    trimmed,
    expanded,
    items,
    searchState,
    safeIndex,
    statusMessage,
    reloadSeq,
    clipHint,
    clipDismissed,
    loupeFrame,
    pendingDeepLink,
    setFocused,
    setQuery,
    setSelectedIndex,
    setStatusMessage,
    setReloadSeq,
    setClipDismissed,
    setPendingDeepLink,
    handleSwitchTab,
    handleTogglePin,
    handlePaste,
    handleCaptureRegion,
    handleStartEyedropper,
    handleCloseLoupe,
    handleCaptureThought,
    handleSaveClipboard,
    handleConfirmDeepLink,
    handleCopyRef,
    handleCopyAssetImage,
    handleOpenMain,
    handleKeyDown,
  }
}
