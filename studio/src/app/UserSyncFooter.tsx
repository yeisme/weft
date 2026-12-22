import { useIsMutating, useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { AlertTriangle, LogIn, RefreshCw, UserCheck } from 'lucide-react'
import { identityQuery } from '../api/endpoints/auth'
import { peerSyncKey, runtimeQuery } from '../api/endpoints/sync'
import { Tooltip } from '../components/ui/Tooltip'
import { useI18n } from '../i18n'
import { useAuthT } from '../i18n/m16AuthCopy'
import { useUIStore } from '../state/ui'

export function UserSyncFooter({
  assetCount,
  onNavigate,
}: {
  assetCount?: number
  onNavigate?: () => void
}) {
  const { t } = useI18n()
  const authT = useAuthT()
  const identityQueryState = useQuery({ ...identityQuery, retry: false })
  const runtimeQueryState = useQuery({ ...runtimeQuery, retry: false })
  const identity = identityQueryState.data
  const runtime = runtimeQueryState.data
  const statusUnavailable = identityQueryState.isError || runtimeQueryState.isError
  const syncing = useIsMutating({ mutationKey: peerSyncKey }) > 0
  const shortcuts = useUIStore((s) => s.setShortcutsOpen)
  const openAuthModal = useUIStore((s) => s.openAuthModal)

  const signedIn = Boolean(identity?.user && identity.user.auth_kind !== 'local')
  const name = identity?.user?.display_name || t('sync.localCreator')
  const mode = runtime?.mode ?? identity?.runtime_mode
  const conflicts = runtime?.open_conflicts
  const status = syncing
    ? 'syncing'
    : conflicts == null
      ? 'unknown'
      : conflicts > 0
        ? 'attention'
        : 'ready'
  const dot = {
    syncing: 'bg-[var(--signal)]',
    ready: 'bg-[var(--ok)]',
    attention: 'bg-[var(--star)]',
    unknown: 'bg-[var(--ink-3)]',
  }
  const subtitle = [
    mode && t(mode === 'headless' ? 'sync.headless' : 'sync.embedded'),
    assetCount !== undefined && t('common.itemsCount', { count: assetCount }),
  ]
    .filter(Boolean)
    .join(' · ')

  const retryStatus = () => {
    void Promise.all([identityQueryState.refetch(), runtimeQueryState.refetch()])
  }

  return (
    <footer className="at-paper shrink-0 space-y-1.5 border-t border-[var(--line)] p-2">
      {statusUnavailable && (
        <div className="flex items-center justify-between gap-1.5 rounded-[var(--radius-control-sm,8px)] border border-[var(--line)] bg-[var(--bg-well)] px-2 py-1 text-[10px] text-[var(--ink-2)]">
          <span className="min-w-0 flex-1 truncate" title={t('sync.dataUnavailable')}>
            {t('sync.dataUnavailable')}
          </span>
          <Tooltip label={t('common.refresh')} side="top">
            <button
              type="button"
              data-testid="user-sync-retry"
              aria-label={t('common.refresh')}
              onClick={retryStatus}
              className="flex size-5 shrink-0 items-center justify-center rounded-full text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
            >
              <RefreshCw className="size-3" />
            </button>
          </Tooltip>
        </div>
      )}

      {conflicts != null && conflicts > 0 && (
        <Link
          to="/sync"
          onClick={onNavigate}
          className="flex items-center justify-between gap-1.5 rounded-[var(--radius-control-sm,8px)] border border-[var(--danger-border)] bg-[var(--danger-bg)] px-2 py-1 text-[10px] font-medium text-[var(--danger)] transition-opacity hover:opacity-85"
        >
          <span className="flex min-w-0 items-center gap-1 truncate">
            <AlertTriangle className="size-3 shrink-0" />
            <span className="truncate">
              {t(conflicts === 1 ? 'sync.conflictOne' : 'sync.conflictCount', {
                count: conflicts,
              })}
            </span>
          </span>
        </Link>
      )}

      <div className="flex items-center gap-1">
        <Link
          to="/sync"
          onClick={onNavigate}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-[var(--radius-control,10px)] px-1.5 py-1 transition-colors duration-[var(--dur-micro)] hover:bg-[var(--bg-hover)]"
        >
          <span className="relative shrink-0">
            <span className="flex size-7 items-center justify-center overflow-hidden whitespace-nowrap rounded-full border border-[var(--line)] bg-[var(--bg-surface)] text-xs font-semibold leading-none text-[var(--ink)] shadow-2xs">
              {identity?.user?.avatar_url ? (
                <img
                  src={identity.user.avatar_url}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="size-full object-cover"
                />
              ) : (
                Array.from(name.trim())[0]?.toUpperCase()
              )}
            </span>
            <span
              role="img"
              aria-label={t(`sync.${status}`)}
              className={`absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full ring-2 ring-[var(--bg-rail)] ${dot[status]}`}
            />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-medium leading-tight text-[var(--ink)]">
              {name}
            </span>
            <span
              className="mt-0.5 block truncate text-[10px] leading-tight text-[var(--ink-3)]"
              title={subtitle || t(`sync.${status}`)}
            >
              {subtitle || t(`sync.${status}`)}
            </span>
            {conflicts != null && conflicts > 0 && (
              <span className="sr-only">
                {t(conflicts === 1 ? 'sync.conflictOne' : 'sync.conflictCount', {
                  count: conflicts,
                })}
              </span>
            )}
          </span>
        </Link>

        {signedIn ? (
          <Tooltip label={authT('title')} side="top">
            <button
              type="button"
              aria-label={authT('title')}
              onClick={() => openAuthModal('login')}
              className="flex size-6 shrink-0 items-center justify-center rounded-full border border-[var(--ok-border)] bg-[var(--ok-bg)] text-[var(--ok)] transition-opacity hover:opacity-85 cursor-pointer"
            >
              <UserCheck className="size-3" />
            </button>
          </Tooltip>
        ) : (
          <Tooltip label={authT('signIn')} side="top">
            <button
              type="button"
              aria-label={authT('signIn')}
              onClick={() => openAuthModal('login')}
              className="flex size-6 shrink-0 items-center justify-center rounded-full border border-[var(--signal-border)] bg-[var(--signal-bg)] text-[var(--signal)] transition-opacity hover:opacity-85 cursor-pointer"
            >
              <LogIn className="size-3" />
            </button>
          </Tooltip>
        )}

        <Tooltip label={t('nav.shortcuts')} keys={['?']} side="top">
          <button
            type="button"
            aria-label={t('nav.shortcuts')}
            onClick={() => shortcuts(true)}
            className="flex size-6 shrink-0 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--bg-surface)] text-[11px] font-medium text-[var(--ink-2)] shadow-2xs transition-colors hover:border-[var(--line-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            ?
          </button>
        </Tooltip>
      </div>
    </footer>
  )
}
