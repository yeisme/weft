import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, ClipboardPaste, Plus, Search, X } from 'lucide-react'
import type { AssetDTO, ListAssetsResponse } from '../../api/types.gen'
import { host, type HostAdapter } from '../../host'
import { CapsuleResultRow } from './CapsuleResultRow'

interface CapsuleAppProps {
  adapter?: HostAdapter
}

export function CapsuleApp({ adapter = host }: CapsuleAppProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [focused, setFocused] = useState(false)
  const [items, setItems] = useState<AssetDTO[]>([])
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [reloadSeq, setReloadSeq] = useState(0)

  const trimmed = query.trim()
  const expanded = focused || trimmed.length > 0

  useEffect(() => {
    if (!statusMessage) return
    const timer = setTimeout(() => setStatusMessage(null), 2200)
    return () => clearTimeout(timer)
  }, [statusMessage])

  useEffect(() => {
    if (!expanded) return
    const controller = new AbortController()
    const sp = new URLSearchParams({ limit: '8' })
    if (trimmed) sp.set('q', trimmed)

    void fetch(`/api/v1/vault/assets?${sp.toString()}`, {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    })
      .then((res) => (res.ok ? (res.json() as Promise<ListAssetsResponse>) : { items: [], total: 0 }))
      .then((data) => {
        setItems(data.items ?? [])
      })
      .catch(() => {
        // Ignore aborts and transient offline errors.
      })

    return () => controller.abort()
  }, [expanded, reloadSeq, trimmed])

  const safeIndex = items.length > 0 ? Math.min(selectedIndex, items.length - 1) : 0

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
      } catch (err) {
        setStatusMessage(err instanceof Error ? err.message : 'Paste failed')
      }
    },
    [adapter],
  )

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const hasClipboardImage = Array.from(e.clipboardData?.files ?? []).some((f) =>
        f.type.startsWith('image/'),
      )
      if (adapter.kind === 'mygo' || hasClipboardImage) {
        e.preventDefault()
        void handlePaste(e)
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [adapter.kind, handlePaste])

  const handleCaptureThought = async () => {
    if (!trimmed) return
    try {
      const res = await fetch('/api/v1/capture/thought', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ content: trimmed, kind: 'thought', source_type: 'ai_chat', auto_tag: true }),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      setQuery('')
      setReloadSeq((n) => n + 1)
      setStatusMessage('Saved Spark')
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Capture failed')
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
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Copy image failed')
    }
  }

  const handleOpenMain = async (route: string) => {
    if (adapter.openMain) {
      await adapter.openMain(route)
      setStatusMessage('Opened in Weft')
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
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

  return (
    <div
      data-testid="capsule-shell"
      data-expanded={expanded ? 'true' : 'false'}
      className={`weft-popover flex w-[360px] flex-col overflow-hidden rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-surface)] text-[var(--ink)] transition-[height] duration-150 ${
        expanded ? 'h-[400px]' : 'h-[56px]'
      }`}
    >
      <div
        style={{ ['--app-region' as string]: 'drag' }}
        className="flex h-[56px] shrink-0 items-center gap-2 px-2.5"
      >
        <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] bg-[var(--accent)] font-mono text-[11px] font-bold text-[var(--accent-fg)]">
          W
        </div>

        <div style={{ ['--app-region' as string]: 'no-drag' }} className="relative flex min-w-0 flex-1 items-center">
          <Search className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-[var(--ink-3)]" />
          <input
            ref={inputRef}
            aria-label="Search Weft assets or capture a Spark"
            value={query}
            onFocus={() => setFocused(true)}
            onChange={(e) => {
              setQuery(e.target.value)
              setSelectedIndex(0)
            }}
            onKeyDown={handleKeyDown}
            placeholder="Search tag:ai or Shift+Enter to save Spark…"
            className="h-8 w-full rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] pl-7 pr-6 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setQuery('')}
              className="absolute right-1.5 text-[var(--ink-3)] hover:text-[var(--ink)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {trimmed && (
          <button
            type="button"
            style={{ ['--app-region' as string]: 'no-drag' }}
            title="Save as Spark (Shift+Enter)"
            aria-label="Save query as Spark"
            onClick={() => void handleCaptureThought()}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] bg-[var(--accent)] text-[var(--accent-fg)] hover:opacity-90 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        )}

        <button
          type="button"
          style={{ ['--app-region' as string]: 'no-drag' }}
          title="Paste clipboard image into Weft (⌘V)"
          aria-label="Paste clipboard image into Vault"
          onClick={() => void handlePaste()}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] border border-[var(--line)] bg-[var(--bg-rail)] text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)] cursor-pointer"
        >
          <ClipboardPaste className="h-3.5 w-3.5" />
        </button>
      </div>

      {expanded && (
        <div className="flex min-h-0 flex-1 flex-col border-t border-[var(--line)]">
          <div className="flex-1 space-y-0.5 overflow-y-auto p-1.5">
            {items.length === 0 ? (
              <div className="py-10 text-center text-[11px] text-[var(--ink-3)]">
                Type to search assets, or press Shift+Enter to save as a Spark.
              </div>
            ) : (
              items.map((asset, idx) => (
                <CapsuleResultRow
                  key={asset.id}
                  asset={asset}
                  active={idx === safeIndex}
                  hostKind={adapter.kind}
                  onHover={() => setSelectedIndex(idx)}
                  onCopyRef={() => void handleCopyRef(asset)}
                  onCopyAsset={(id) => void handleCopyAssetImage(id)}
                  onOpenMain={(route) => void handleOpenMain(route)}
                />
              ))
            )}
          </div>

          <footer className="flex items-center justify-between border-t border-[var(--line)] bg-[var(--bg-rail)] px-3 py-1.5 text-[10px] text-[var(--ink-3)]">
            {statusMessage ? (
              <span className="flex items-center gap-1 text-[var(--ok)]">
                <Check className="h-3 w-3" />
                {statusMessage}
              </span>
            ) : (
              <span>Enter copy ref · ⌘V paste</span>
            )}
            <button
              type="button"
              onClick={() => void handleOpenMain('/library')}
              className="text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer"
            >
              Open Weft
            </button>
          </footer>
        </div>
      )}
    </div>
  )
}
