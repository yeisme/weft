import { useCallback, useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Activity, Database, RefreshCw, Trash2 } from 'lucide-react'
import { useM20ShellAiT } from '../../i18n/m20ShellAiCopy'
import { useUIStore } from '../../state/ui'

interface CacheStats {
  queryEntries: number
  storageKeys: number
  storageBytes: number
  mediaEntries: number
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

async function collectCacheStats(queryCount: number): Promise<CacheStats> {
  let storageKeys = 0
  let storageBytes = 0
  try {
    if (typeof localStorage !== 'undefined') {
      storageKeys = localStorage.length
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i)
        if (k) {
          const v = localStorage.getItem(k) ?? ''
          storageBytes += (k.length + v.length) * 2
        }
      }
    }
  } catch {
    // ignore storage errors
  }

  let mediaEntries = 0
  try {
    if (typeof caches !== 'undefined') {
      const has = await caches.has('weft-media-v1')
      if (has) {
        const cache = await caches.open('weft-media-v1')
        const keys = await cache.keys()
        mediaEntries = keys.length
      }
    }
  } catch {
    // ignore Cache API unavailability
  }

  return { queryEntries: queryCount, storageKeys, storageBytes, mediaEntries }
}

export function LocalCacheDiagnosticsPanel() {
  const t = useM20ShellAiT()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const [stats, setStats] = useState<CacheStats>(() => ({
    queryEntries: qc.getQueryCache().getAll().length,
    storageKeys: 0,
    storageBytes: 0,
    mediaEntries: 0,
  }))
  const [pingResult, setPingResult] = useState<{ ms: number; status: string } | null>(null)
  const [pinging, setPinging] = useState(false)

  const refreshStats = useCallback(() => {
    const queryCount = qc.getQueryCache().getAll().length
    void collectCacheStats(queryCount).then(setStats)
  }, [qc])

  useEffect(() => {
    refreshStats()
  }, [refreshStats])

  const handlePing = async () => {
    setPinging(true)
    const start = performance.now()
    try {
      const res = await fetch('/api/v1/health')
      const ms = Math.max(1, Math.round(performance.now() - start))
      setPingResult({ ms, status: res.ok ? `OK (${res.status})` : `HTTP ${res.status}` })
    } catch {
      const ms = Math.max(1, Math.round(performance.now() - start))
      setPingResult({ ms, status: 'Offline' })
    } finally {
      setPinging(false)
    }
  }

  const handleClearMediaCache = async () => {
    try {
      if (typeof caches !== 'undefined') {
        await caches.delete('weft-media-v1')
      }
    } catch {
      // ignore Cache API unavailability
    }
    pushToast({ tone: 'success', title: t('diagClearMediaDone') })
    refreshStats()
  }

  return (
    <section
      data-testid="sync-diagnostics-panel"
      className="rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--bg-surface)] p-4"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--ink)]">
          <Database className="h-4 w-4 text-[var(--signal)]" />
          <span>{t('diagTitle')}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="diag-refresh-btn"
            onClick={refreshStats}
            className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--line)] px-2.5 text-[11px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            <RefreshCw className="h-3 w-3" />
            <span>{t('diagRefreshBtn')}</span>
          </button>
          <button
            type="button"
            data-testid="diag-ping-btn"
            disabled={pinging}
            onClick={() => void handlePing()}
            className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--line)] px-2.5 text-[11px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:opacity-50 cursor-pointer"
          >
            <Activity className="h-3 w-3" />
            <span>{t('diagPingBtn')}</span>
          </button>
          <button
            type="button"
            data-testid="diag-clear-media-btn"
            onClick={() => void handleClearMediaCache()}
            className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--line)] px-2.5 text-[11px] text-[var(--danger)] hover:bg-[var(--danger-bg)] cursor-pointer"
          >
            <Trash2 className="h-3 w-3" />
            <span>{t('diagClearMediaBtn')}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-[var(--radius-control)] bg-[var(--bg-well)] px-3 py-2">
          <div className="text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
            {t('diagQueryCache')}
          </div>
          <div data-testid="diag-query-count" className="mt-0.5 font-mono text-sm font-semibold text-[var(--ink)]">
            {t('diagEntriesCount', { count: stats.queryEntries })}
          </div>
          <div className="font-mono text-[10px] text-[var(--ink-3)]">
            localStorage: {stats.storageKeys} · {t('diagEstSize', { size: formatBytes(stats.storageBytes) })}
          </div>
        </div>

        <div className="rounded-[var(--radius-control)] bg-[var(--bg-well)] px-3 py-2">
          <div className="text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
            {t('diagMediaCache')}
          </div>
          <div data-testid="diag-media-count" className="mt-0.5 font-mono text-sm font-semibold text-[var(--ink)]">
            {t('diagEntriesCount', { count: stats.mediaEntries })}
          </div>
        </div>

        <div className="rounded-[var(--radius-control)] bg-[var(--bg-well)] px-3 py-2">
          <div className="text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
            {t('diagPingBtn')}
          </div>
          <div data-testid="diag-ping-result" className="mt-0.5 font-mono text-sm font-semibold text-[var(--ink)]">
            {pingResult ? t('diagPingResult', pingResult) : '—'}
          </div>
        </div>
      </div>
    </section>
  )
}
