import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { runtimeQuery } from '../../api/endpoints/sync'
import { PageFrame } from '../../components/ui/PageFrame'
import { Kinds } from '../../components/page/PageBar'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { AccountOAuthPanel } from './AccountOAuthPanel'
import { CompanionClientsPanel } from './CompanionClientsPanel'
import { ConflictResolverPanel } from './ConflictResolverPanel'
import { MultiDeviceSyncPanel } from './MultiDeviceSyncPanel'
import { RuntimeModePanel } from './RuntimeModePanel'

const tabs = ['account', 'devices', 'conflicts', 'runtime'] as const

export default function SyncCenterPage() {
  const { t } = useI18n()
  const [tab, setTab] = useState<typeof tabs[number]>('account')
  const runtime = useQuery(runtimeQuery)
  const readOnly = useUIStore(s => s.daemonReadonly || s.authLocked)
  return (
    <PageFrame testId="sync-center" title={t('sync.title')}
      toolbar={<Kinds value={tab} onChange={setTab} label={t('sync.title')}
        options={tabs.map(value => ({ value, label: t(`sync.${value}`), count: value === 'conflicts' ? runtime.data?.open_conflicts : undefined }))} />}>
      <div className="mx-auto max-w-5xl space-y-5">
        {tab === 'account' && <AccountOAuthPanel readOnly={readOnly} />}
        {tab === 'devices' && (
          <>
            <MultiDeviceSyncPanel readOnly={readOnly} />
            <CompanionClientsPanel readOnly={readOnly} />
          </>
        )}
        {tab === 'conflicts' && <ConflictResolverPanel readOnly={readOnly} />}
        {tab === 'runtime' && <RuntimeModePanel readOnly={readOnly} />}
      </div>
    </PageFrame>
  )
}
