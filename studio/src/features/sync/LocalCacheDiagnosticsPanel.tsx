import { useCallback, useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Activity, Database, RefreshCw, Trash2 } from 'lucide-react'
import { Button } from '../../components/ui/Button'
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
      className="rounded-[var(--radius-card,14px)] border border-[var(--line)] bg-[var(--bg-surface)] px-4 py-3 sm:px-5 shadow-[var(--specular-top),var(--shadow-card)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--ink)]">
          <Database className="h-3.5 w-3.5 text-[var(--ink-3)]" />
          <span>{t('diagTitle')}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <Button
            size="xs"
            variant="ghost"
            data-testid="diag-refresh-btn"
            onClick={refreshStats}
          >
            <RefreshCw className="h-3 w-3" />
            <span>{t('diagRefreshBtn')}</span>
          </Button>
          <Button
            size="xs"
            variant="ghost"
            data-testid="diag-ping-btn"
            loading={pinging}
            onClick={() => void handlePing()}
          >
            {!pinging && <Activity className="h-3 w-3" />}
            <span>{t('diagPingBtn')}</span>
          </Button>
          <Button
            size="xs"
            variant="ghost"
            data-testid="diag-clear-media-btn"
            className="text-[var(--danger)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)]"
            onClick={() => void handleClearMediaCache()}
          >
            <Trash2 className="h-3 w-3" />
            <span>{t('diagClearMediaBtn')}</span>
          </Button>
        </div>
      </div>

      <dl className="grid grid-cols-1 gap-y-2.5 border-t border-[var(--line)] pt-2.5 sm:grid-cols-3 sm:divide-x sm:divide-[var(--line)]">
        <div className="min-w-0 sm:pr-4">
          <dt className="text-[11px] text-[var(--ink-3)]">{t('diagQueryCache')}</dt>
          <dd className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span
              data-testid="diag-query-count"
              className="text-[13px] font-semibold tabular-nums text-[var(--ink)]"
            >
              {t('diagEntriesCount', { count: stats.queryEntries })}
            </span>
            <span className="text-[11px] tabular-nums text-[var(--ink-3)]">
              localStorage {stats.storageKeys} · {t('diagEstSize', { size: formatBytes(stats.storageBytes) })}
            </span>
          </dd>
        </div>

        <div className="min-w-0 sm:px-4">
          <dt className="text-[11px] text-[var(--ink-3)]">{t('diagMediaCache')}</dt>
          <dd
            data-testid="diag-media-count"
            className="mt-0.5 text-[13px] font-semibold tabular-nums text-[var(--ink)]"
          >
            {t('diagEntriesCount', { count: stats.mediaEntries })}
          </dd>
        </div>

        <div className="min-w-0 sm:pl-4">
          <dt className="text-[11px] text-[var(--ink-3)]">{t('diagPingBtn')}</dt>
          <dd
            data-testid="diag-ping-result"
            className="mt-0.5 text-[13px] font-semibold tabular-nums text-[var(--ink)]"
          >
            {pingResult ? t('diagPingResult', pingResult) : '—'}
          </dd>
        </div>
      </dl>
    </section>
  )
}
