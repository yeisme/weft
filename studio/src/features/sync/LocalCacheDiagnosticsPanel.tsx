import { useCallback, useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { Part, SetRow } from '../../components/page/Part'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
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
  const zh = useI18n().locale === 'zh-CN'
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
    <Part name={t('diagTitle')} testId="sync-diagnostics-panel" note={zh ? '只是这个浏览器里的临时副本。清掉不会丢素材，下次打开会慢一点。' : 'Only copies in this browser. Clearing them loses nothing, the next visit is a little slower.'}>
      <SetRow name={t('diagQueryCache')} help={<span className="tabular-nums">{zh ? '界面记住的设置' : 'What the interface remembers'} {stats.storageKeys} · {t('diagEstSize', { size: formatBytes(stats.storageBytes) })}</span>}>
        <span data-testid="diag-query-count" className="tabular-nums">{t('diagEntriesCount', { count: stats.queryEntries })}</span>
        <button type="button" className="weft-icon-btn" data-testid="diag-refresh-btn" aria-label={t('diagRefreshBtn')} title={t('diagRefreshBtn')} onClick={refreshStats}><RefreshCw size={15} /></button>
      </SetRow>
      <SetRow name={t('diagMediaCache')}>
        <span data-testid="diag-media-count" className="tabular-nums">{t('diagEntriesCount', { count: stats.mediaEntries })}</span>
        <Button size="sm" data-testid="diag-clear-media-btn" onClick={() => void handleClearMediaCache()}>{t('diagClearMediaBtn')}</Button>
      </SetRow>
      <SetRow name={zh ? '和 Weft 服务的连接' : 'Connection to Weft'}>
        <span data-testid="diag-ping-result" className="tabular-nums">{pingResult ? t('diagPingResult', pingResult) : ''}</span>
        <Button size="sm" data-testid="diag-ping-btn" loading={pinging} onClick={() => void handlePing()}>{t('diagPingBtn')}</Button>
      </SetRow>
    </Part>
  )
}
