import { useIsMutating, useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { identityQuery } from '../api/endpoints/auth'
import { peerSyncKey, runtimeQuery } from '../api/endpoints/sync'
import { useI18n } from '../i18n'
import { useUIStore } from '../state/ui'

export function UserSyncFooter({ assetCount, onNavigate }: { assetCount?: number; onNavigate?: () => void }) {
  const { t } = useI18n()
  const identity = useQuery(identityQuery).data
  const runtime = useQuery(runtimeQuery).data
  const syncing = useIsMutating({ mutationKey: peerSyncKey }) > 0
  const shortcuts = useUIStore(s => s.setShortcutsOpen)
  const name = identity?.user?.display_name || t('sync.localCreator')
  const mode = runtime?.mode ?? identity?.runtime_mode
  const conflicts = runtime?.open_conflicts
  const status = syncing ? 'syncing' : conflicts == null ? 'unknown' : conflicts > 0 ? 'attention' : 'ready'
  const dot = { syncing: 'bg-[var(--signal)]', ready: 'bg-[var(--ok)]', attention: 'bg-[var(--star)]', unknown: 'bg-[var(--ink-3)]' }
  const subtitle = [
    mode && t(mode === 'headless' ? 'sync.headless' : 'sync.embedded'),
    assetCount !== undefined && t('common.itemsCount', { count: assetCount }),
  ].filter(Boolean).join(' · ')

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
          <span className="block truncate text-[10px] text-[var(--ink-3)]" title={subtitle}>{subtitle}</span>
        </span>
        {conflicts != null && conflicts > 0 && <span className="shrink-0 rounded-full bg-[var(--danger-bg)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--danger)]">
          {t(conflicts === 1 ? 'sync.conflictOne' : 'sync.conflictCount', { count: conflicts })}
        </span>}
      </Link>
      <button type="button" title={t('nav.shortcuts')} aria-label={t('nav.shortcuts')} onClick={() => shortcuts(true)}
        className="size-5 shrink-0 rounded-full border border-[var(--line)] text-[11px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)]">?</button>
    </footer>
  )
}
