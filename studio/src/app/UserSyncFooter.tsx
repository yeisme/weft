import { useIsMutating, useQuery } from '@tanstack/react-query'
import { Link, useLocation } from 'react-router-dom'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { identityQuery } from '../api/endpoints/auth'
import { peerSyncKey, runtimeQuery } from '../api/endpoints/sync'
import { SettingsIcon } from '../components/icons/settings'
import { Tooltip } from '../components/ui/Tooltip'
import { sayName } from '../features/sync/firstNames'
import { useI18n } from '../i18n'
import { formatShortcutKeys, usePlatformInfo } from './platform'

const DOT = { syncing: 'var(--signal)', ready: 'var(--ok)', attention: 'var(--star)', unknown: 'var(--ink-3)' }

/** Who somebody is and whether their devices agree, with the settings beside it. */
export function UserSyncFooter({ assetCount, onNavigate }: { assetCount?: number; onNavigate?: () => void }) {
  const { locale, t } = useI18n()
  const { platform } = usePlatformInfo()
  const { pathname } = useLocation()
  const who = useQuery({ ...identityQuery, retry: false })
  const run = useQuery({ ...runtimeQuery, retry: false })
  const syncing = useIsMutating({ mutationKey: peerSyncKey }) > 0
  const user = who.data?.user
  const name = sayName(user?.display_name, locale === 'zh-CN') || t('sync.localCreator')
  const mode = run.data?.mode ?? who.data?.runtime_mode
  const conflicts = run.data?.open_conflicts
  const status = syncing ? 'syncing' : conflicts == null ? 'unknown' : conflicts > 0 ? 'attention' : 'ready'
  const facts = [mode && t(mode === 'headless' ? 'sync.headless' : 'sync.embedded'), assetCount !== undefined && t('common.itemsCount', { count: assetCount })].filter(Boolean).join(' · ') || t(`sync.${status}`)

  return (
    <footer className="weft-who">
      {(who.isError || run.isError) && (
        <div className="weft-who-note">
          <span title={t('sync.dataUnavailable')}>{t('sync.dataUnavailable')}</span>
          <Tooltip label={t('common.refresh')} side="top">
            <button type="button" className="weft-icon-btn" data-size="sm" data-testid="user-sync-retry" aria-label={t('common.refresh')} onClick={() => void Promise.all([who.refetch(), run.refetch()])}><RefreshCw size={13} /></button>
          </Tooltip>
        </div>
      )}
      {conflicts != null && conflicts > 0 && (
        <Link to="/settings/conflicts" onClick={onNavigate} className="weft-who-note" data-tone="bad">
          <AlertTriangle size={13} aria-hidden="true" /><span>{t(conflicts === 1 ? 'sync.conflictOne' : 'sync.conflictCount', { count: conflicts })}</span>
        </Link>
      )}
      <div className="flex items-center gap-1">
        <Link to="/settings/account" onClick={onNavigate} className="weft-who-me">
          <span className="weft-who-face">
            {user?.avatar_url ? <img src={user.avatar_url} alt="" referrerPolicy="no-referrer" /> : Array.from(name.trim())[0]?.toUpperCase()}
            <i role="img" aria-label={t(`sync.${status}`)} style={{ background: DOT[status] }} />
          </span>
          <span className="min-w-0 flex-1"><b>{name}</b><small title={facts}>{facts}</small></span>
        </Link>
        <Tooltip label={t('nav.settings')} keys={formatShortcutKeys(['mod', ','], platform)} side="top">
          <Link to="/settings" onClick={onNavigate} className="weft-icon-btn" data-testid="rail-settings" aria-label={t('nav.settings')} aria-current={pathname.startsWith('/settings') ? 'page' : undefined}><SettingsIcon size={17} /></Link>
        </Tooltip>
      </div>
    </footer>
  )
}
