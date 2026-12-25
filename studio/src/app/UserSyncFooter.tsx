import { useIsMutating, useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { identityQuery } from '../api/endpoints/auth'
import { peerSyncKey, runtimeQuery } from '../api/endpoints/sync'
import { Tooltip } from '../components/ui/Tooltip'
import { useI18n } from '../i18n'
import { ThemeSwitcher } from './ThemeSwitcher'

export function UserSyncFooter({
  assetCount,
  onNavigate,
}: {
  assetCount?: number
  onNavigate?: () => void
}) {
  const { t } = useI18n()
  const identityQueryState = useQuery({ ...identityQuery, retry: false })
  const runtimeQueryState = useQuery({ ...runtimeQuery, retry: false })
  const identity = identityQueryState.data
  const runtime = runtimeQueryState.data
  const statusUnavailable = identityQueryState.isError || runtimeQueryState.isError
  const syncing = useIsMutating({ mutationKey: peerSyncKey }) > 0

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
    <footer className="shrink-0 space-y-1.5 px-2.5 pt-1.5 pb-2.5">
      {statusUnavailable && (
        <div className="flex items-center justify-between gap-1.5 rounded-[var(--radius-control-sm)] bg-[var(--bg-well)] px-2 py-1 text-[10px] text-[var(--ink-2)]">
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
          className="flex min-w-0 flex-1 items-center gap-2 rounded-[8px] px-2 py-1.5 hover:bg-[var(--bg-hover)]"
        >
          <span className="relative shrink-0">
            <span className="flex size-7 items-center justify-center overflow-hidden whitespace-nowrap rounded-full bg-[var(--bg-active)] text-[12px] font-semibold leading-none text-[var(--ink)]">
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
            <span className="block truncate text-[13px] leading-4 font-medium text-[var(--ink)]">
              {name}
            </span>
            <span
              className="block truncate text-[11px] leading-4 text-[var(--ink-3)]"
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

        <ThemeSwitcher />
      </div>
    </footer>
  )
}
