import { useCallback, useEffect, useRef, useState } from 'react'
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
import type { CapsuleWords } from './capsuleWords'

/** Above this the desktop window has grown: closed it is 64 px high, give or take the rounding of a scaled display. */
const GROWN = 96

export function useCapsuleController(adapter: HostAdapter, isStandaloneLoupe: boolean, words: CapsuleWords) {
  const [tab, setTab] = useState<CapsuleTab>('search')
  const [pinned, setPinned] = useState(false)
  const [query, setQuery] = useState('')
  const [focused, setFocused] = useState(false)
  const [results, setResults] = useState<{ query: string; items: AssetDTO[]; failed: boolean }>()
  const [selectedIndex, setSelectedIndex] = useState(0)
  // An object, so that the same words said again are shown for their full time again.
  const [status, setStatus] = useState<{ text: string } | null>(null)
  const statusMessage = status?.text ?? null
  const setStatusMessage = useCallback((text: string) => setStatus({ text }), [])
  const [reloadSeq, setReloadSeq] = useState(0)
  const [clipSeq, setClipSeq] = useState(0)
  const [clipHint, setClipHint] = useState<ClipboardInspection | null>(null)
  const [clipDismissed, setClipDismissed] = useState(false)
  const [loupeFrame, setLoupeFrame] = useState<ScreenFreezeResult | null>(null)
  const [pendingDeepLink, setPendingDeepLink] = useState<DeepLinkCapturePayload | null>(null)

  // The desktop window stays as tall as it last grew to: what is in it has to fill it.
  const [tall, setTall] = useState(() => adapter.kind === 'mygo' && window.innerHeight > GROWN)
  useEffect(() => {
    if (adapter.kind !== 'mygo') return
    const measure = () => setTall(window.innerHeight > GROWN)
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [adapter.kind])

  const trimmed = query.trim()
  // Enter only acts on results for the current query, even on a slow connection.
  const current = results?.query === trimmed ? results : undefined
  const items = current?.items ?? []
  const searchState = !current ? 'pending' as const : current.failed ? 'error' as const : 'ready' as const
  const expanded =
    tab !== 'search' || tall || focused || trimmed.length > 0 || pendingDeepLink !== null
  const safeIndex = items.length > 0 ? Math.min(selectedIndex, items.length - 1) : 0

  // The desktop makes its window tall only for Recent and Collect, and keeps it tall afterwards. Without
  // asking for Recent once, what is searched for would be drawn below the edge of a window 64 px high.
  const echoes = useRef(0)
  useEffect(() => {
    if (adapter.kind !== 'mygo' || isStandaloneLoupe || tab !== 'search' || !expanded || window.innerHeight > GROWN) return
    echoes.current += 1
    void (async () => {
      try {
        await adapter.setCapsuleMode?.('recent')
        await adapter.setCapsuleMode?.('search')
      } catch {
        echoes.current -= 1
      }
    })()
  }, [adapter, expanded, isStandaloneLoupe, tab])

  useEffect(() => {
    if (!status) return
    const timer = setTimeout(() => setStatus(null), 2400)
    return () => clearTimeout(timer)
  }, [status])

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
        // The Recent that was only asked for to grow the window is not a change of view.
        if (echoes.current > 0 && evt.state.mode === 'recent') echoes.current -= 1
        else if (evt.state.mode === 'search' || evt.state.mode === 'drop' || evt.state.mode === 'recent') {
          setTab(evt.state.mode)
        }
        setPinned(evt.state.pinned)
        if (evt.state.visible) setClipSeq((n) => n + 1)
      } else if (evt.type === 'capsule.captured') {
        setReloadSeq((n) => n + 1)
        setStatusMessage(words.captured)
      } else if (evt.type === 'capsule.loupe_ready') {
        setLoupeFrame(evt.frame)
      } else if (evt.type === 'capsule.deeplink_capture') {
        setTab('search')
        setPendingDeepLink(evt.capture)
      }
    })
  }, [adapter, setStatusMessage, words])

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

  /** Whether something came in: the caller must not say it did when it did not. */
  const handlePaste = useCallback(
    async (e?: ClipboardEvent) => {
      try {
        const res = await adapter.pasteToVault(e)
        if (!res) {
          setStatusMessage(words.noPicture)
          return false
        }
        setReloadSeq((n) => n + 1)
        setStatusMessage(words.captured)
        return true
      } catch (err) {
        // The desktop answers an empty clipboard with an error and not with nothing.
        setStatusMessage(String((err as Error | undefined)?.message ?? err).includes('clipboard_empty') ? words.noPicture : words.pasteFailed)
        return false
      }
    },
    [adapter, setStatusMessage, words],
  )

  useEffect(() => {
    if (isStandaloneLoupe) return
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? [])
      // Words going into a field (a tag, what is searched for) are the field's to take.
      const field = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement
      if (field && files.length === 0 && e.clipboardData?.getData('text/plain')) return
      const hasImage = files.some((f) => f.type.startsWith('image/'))
      if (adapter.kind === 'mygo' || hasImage) {
        e.preventDefault()
        void handlePaste(e)
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [adapter.kind, handlePaste, isStandaloneLoupe])

  /**
   * ⌘V in the field of the desktop app: words go into the field, anything else into the library. The desktop
   * pastes from its own clipboard, so it is asked first which of the two is there.
   */
  const pasteIntoField = async (field: HTMLInputElement) => {
    const start = field.selectionStart ?? field.value.length
    const end = field.selectionEnd ?? start
    const info = await adapter.inspectClipboard?.().catch(() => null)
    if (info && (info.kind === 'text' || info.kind === 'url' || info.kind === 'code' || info.kind === 'color')) {
      const text = (info.content || info.url || info.colorRaw || info.preview || '').replace(/\s*[\r\n]+\s*/g, ' ')
      setQuery((now) => now.slice(0, start) + text + now.slice(end))
      setSelectedIndex(0)
      return
    }
    await handlePaste()
  }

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
    } catch {
      setPinned(!next)
      setStatusMessage(words.pinFailed)
    }
  }

  const handleCaptureRegion = async () => {
    if (!adapter.captureRegion) {
      setStatusMessage(words.desktopOnly)
      return
    }
    try {
      const res = await adapter.captureRegion({ stage: 'spark' })
      if (res.cancelled) return
      // A browser has no way to capture at all; a desktop may run on a system that cannot.
      if (res.unsupported) setStatusMessage(adapter.kind === 'browser' ? words.desktopOnly : words.shotElsewhere)
      else if (res.asset?.asset.id) {
        setReloadSeq((n) => n + 1)
        setStatusMessage(words.shot)
      }
    } catch {
      setStatusMessage(words.shotFailed)
    }
  }

  const handleStartEyedropper = async () => {
    if (!adapter.startScreenEyedropper) {
      setStatusMessage(words.desktopOnly)
      return
    }
    try {
      const res = await adapter.startScreenEyedropper()
      if (res.cancelled) return
      if (res.unsupported) setStatusMessage(words.pickUnsupported)
      else if (res.pickedHex) {
        await adapter.copyText(res.pickedHex)
        setStatusMessage(words.copiedValue(res.pickedHex))
      } else if (!res.overlayOpened && res.dataUrl) {
        setLoupeFrame(res)
      }
    } catch {
      setStatusMessage(words.pickFailed)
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
      setStatusMessage(words.kept('thought'))
    } catch {
      setStatusMessage(words.lineFailed)
    }
  }

  const handleSaveClipboard = async (info: ClipboardInspection) => {
    try {
      const kept = await saveSmartClipboardItem(info, () => handlePaste())
      // Nothing came in from the clipboard: paste has said why, and the line stays.
      if (!kept) return
      setClipDismissed(true)
      if (kept === 'media') return
      setReloadSeq((n) => n + 1)
      setStatusMessage(words.kept(kept))
    } catch {
      setStatusMessage(words.keepFailed)
    }
  }

  const handleConfirmDeepLink = async () => {
    if (!pendingDeepLink) return
    const dl = pendingDeepLink
    setPendingDeepLink(null)
    try {
      const kept = await confirmDeepLinkCapture(dl)
      setReloadSeq((n) => n + 1)
      setStatusMessage(words.kept(kept))
    } catch {
      // What was sent must not be lost: it waits on its line to be tried again.
      setPendingDeepLink((now) => now ?? dl)
      setStatusMessage(words.keepFailed)
    }
  }

  const handleCopyRef = async (asset: AssetDTO) => {
    try {
      await adapter.copyText(`weft://asset/${asset.id}`)
      setStatusMessage(words.refCopied)
    } catch {
      setStatusMessage(words.copyFailed)
    }
  }

  const handleCopyAssetImage = async (assetId: string) => {
    try {
      await adapter.copyAsset(assetId)
      setStatusMessage(words.pictureCopied)
    } catch {
      setStatusMessage(adapter.kind === 'browser' ? words.desktopOnly : words.pictureFailed)
    }
  }

  const handleOpenMain = async (route: string) => {
    if (!adapter.openMain) return
    try {
      await adapter.openMain(route)
    } catch {
      setStatusMessage(words.openFailed)
    }
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // While an input method is composing, Enter, Escape and the arrows are its keys.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'v') {
      if (adapter.kind === 'mygo') {
        e.preventDefault()
        void pasteIntoField(e.currentTarget)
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
    tall,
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
