import { useIsMutating, useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { RefreshCw } from 'lucide-react'
import { identityQuery } from '../api/endpoints/auth'
import { peerSyncKey, runtimeQuery } from '../api/endpoints/sync'
import { licenseQuery } from '../api/endpoints/license'
import { useI18n } from '../i18n'
import { useAuthT } from '../i18n/m16AuthCopy'
import { useUIStore } from '../state/ui'

export function UserSyncFooter({ assetCount, onNavigate }: { assetCount?: number; onNavigate?: () => void }) {
  const { t } = useI18n()
  const authT = useAuthT()
  const identityQueryState = useQuery({ ...identityQuery, retry: false })
  const runtimeQueryState = useQuery({ ...runtimeQuery, retry: false })
  const licenseQueryState = useQuery({ ...licenseQuery, retry: false })
  const identity = identityQueryState.data
  const runtime = runtimeQueryState.data
  const license = licenseQueryState.data
  const statusUnavailable = identityQueryState.isError || runtimeQueryState.isError || licenseQueryState.isError
  const syncing = useIsMutating({ mutationKey: peerSyncKey }) > 0
  const shortcuts = useUIStore(s => s.setShortcutsOpen)
  const openAuthModal = useUIStore(s => s.openAuthModal)
  const name = statusUnavailable && !identity ? t('sync.dataUnavailable') : identity?.user?.display_name || t('sync.localCreator')
  const mode = runtime?.mode ?? identity?.runtime_mode
  const conflicts = runtime?.open_conflicts
  const status = syncing ? 'syncing' : conflicts == null ? 'unknown' : conflicts > 0 ? 'attention' : 'ready'
  const dot = { syncing: 'bg-[var(--signal)]', ready: 'bg-[var(--ok)]', attention: 'bg-[var(--star)]', unknown: 'bg-[var(--ink-3)]' }
  const subtitle = [
    mode && t(mode === 'headless' ? 'sync.headless' : 'sync.embedded'),
    assetCount !== undefined && t('common.itemsCount', { count: assetCount }),
  ].filter(Boolean).join(' · ')
  const signedIn = Boolean(identity?.user && identity.user.auth_kind !== 'local')
  const badge = licenseQueryState.isError
    ? t('sync.unknown')
    : license?.tier === 'trial'
    ? authT('badgeTrial', { days: license.trial_days_left })
    : license?.tier === 'pro' || license?.tier === 'studio' || license?.tier === 'team'
      ? authT('badgePro')
      : authT('badgeFree')
  const openTab = signedIn || Boolean(license?.pro_active) ? 'license' : 'login'

  const retryStatus = () => {
    void Promise.all([
      identityQueryState.refetch(),
      runtimeQueryState.refetch(),
      licenseQueryState.refetch(),
    ])
  }

  return (
    <footer className="flex shrink-0 items-center gap-1 border-t border-[var(--line)] p-1.5">
      <Link to="/sync" onClick={onNavigate} title={t('sync.title')}
        className="flex min-w-0 flex-1 items-center gap-2 rounded-[10px] p-1.5 hover:bg-[var(--bg-hover)]">
        <span className="relative shrink-0">
          <span className="flex size-7 items-center justify-center overflow-hidden whitespace-nowrap rounded-full bg-[var(--bg-active)] text-xs font-semibold leading-none">
            {identity?.user?.avatar_url
              ? <img src={identity.user.avatar_url} alt="" referrerPolicy="no-referrer" className="size-full object-cover" />
              : Array.from(name.trim())[0]?.toUpperCase()}
          </span>
          <span role="img" aria-label={t(`sync.${status}`)}
            className={`absolute bottom-0 right-0 size-2 rounded-full ring-2 ring-[var(--bg-surface)] ${dot[status]}`} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs font-medium">{name}</span>
          <span className="block truncate text-[10px] text-[var(--ink-3)]" title={subtitle}>{statusUnavailable ? t('sync.dataUnavailable') : subtitle}</span>
          {conflicts != null && conflicts > 0 && <span className="sr-only">{t(conflicts === 1 ? 'sync.conflictOne' : 'sync.conflictCount', { count: conflicts })}</span>}
        </span>
      </Link>
      {statusUnavailable && (
        <button
          type="button"
          data-testid="user-sync-retry"
          aria-label={t('common.refresh')}
          title={t('sync.dataUnavailable')}
          onClick={retryStatus}
          className="flex size-6 shrink-0 items-center justify-center rounded-full text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
        >
          <RefreshCw className="size-3.5" />
        </button>
      )}
      <button type="button" onClick={() => openAuthModal(openTab)} title={authT('title')}
        className="shrink-0 rounded-full bg-[var(--star-bg)] px-2 py-1 text-[10px] font-medium text-[var(--star)] hover:opacity-85 cursor-pointer">
        {badge}
      </button>
      {conflicts != null && conflicts > 0 && <Link to="/sync" onClick={onNavigate} title={t('sync.conflicts')} className="shrink-0 rounded-full bg-[var(--danger-bg)] px-1.5 py-1 text-[10px] font-medium text-[var(--danger)] hover:opacity-80">
        {t(conflicts === 1 ? 'sync.conflictOne' : 'sync.conflictCount', { count: conflicts })}
      </Link>}
      <button type="button" title={t('nav.shortcuts')} aria-label={t('nav.shortcuts')} onClick={() => shortcuts(true)}
        className="size-5 shrink-0 rounded-full border border-[var(--line)] text-[11px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)]">?</button>
    </footer>
  )
}
