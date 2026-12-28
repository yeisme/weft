import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { KeyRound, Puzzle, Terminal } from 'lucide-react'
import { companionQueryKeys, listCompanionClients, revokeCompanionClient } from '../../api/endpoints/companion'
import type { CompanionClientDTO } from '../../api/types.gen'
import { Part } from '../../components/page/Part'
import { Question } from '../../components/page/Question'
import { Button } from '../../components/ui/Button'
import { Skeleton } from '../../components/ui/Skeleton'
import { useI18n } from '../../i18n'
import { useRegionCompanionT } from '../../i18n/regionCompanionCopy'
import { formatCompanionKindLabel, formatCompanionScopeLabel } from './companionLabels'
import { useSyncAction } from './syncControls'

const SIGNS: Record<string, typeof Puzzle> = { clipper: Puzzle, raycast: Terminal, shortcuts: Terminal }

function ClientLine({ client, readOnly }: { client: CompanionClientDTO; readOnly: boolean }) {
  const { locale } = useI18n()
  const zh = locale === 'zh-CN'
  const rc = useRegionCompanionT()
  const qc = useQueryClient()
  const action = useSyncAction()
  const [asking, setAsking] = useState(false)
  const gone = Boolean(client.revoked_at)
  const Sign = SIGNS[(client.kind ?? '').toLowerCase()] ?? KeyRound
  const revoke = () => {
    setAsking(false)
    action.mutate(async () => {
      await revokeCompanionClient(client.id)
      await qc.invalidateQueries({ queryKey: companionQueryKeys.clients })
      return rc('clients.revokedToast', { name: client.name })
    })
  }
  return (
    <div className="weft-line" data-tall="" data-off={gone || undefined} data-testid={`companion-client-row-${client.id}`}>
      <span className="weft-line-sign"><Sign size={17} strokeWidth={1.7} /></span>
      <div className="weft-line-words">
        <b>{client.name}<em>{gone ? rc('clients.revoked') : formatCompanionKindLabel(rc, client.kind)}</em></b>
        <small>{[...(client.scopes ?? []).map((scope) => formatCompanionScopeLabel(rc, scope)), client.last_used_at ? rc('clients.lastUsed', { time: new Date(client.last_used_at).toLocaleString(locale) }) : rc('clients.neverUsed')].join(' · ')}</small>
        {client.allowed_origin && <small title={client.allowed_origin}>{client.allowed_origin}</small>}
      </div>
      {!gone && <Button size="sm" data-testid={`companion-revoke-${client.id}`} disabled={readOnly || action.isPending} onClick={() => setAsking(true)}>{action.isPending ? rc('clients.revoking') : rc('clients.revoke')}</Button>}
      {asking && <Question testId="companion-revoke" title={zh ? `不再让「${client.name}」访问？` : `Stop “${client.name}” from getting in?`} yes={rc('clients.revoke')} onNo={() => setAsking(false)} onYes={revoke}
        body={zh ? '它马上就读不到也存不进素材库了。要恢复得重新配对。' : 'It can no longer read or add to your library. To go on, pair it again.'} />}
    </div>
  )
}

/** Small tools that may get into the library: the browser extension, Raycast, shortcuts. */
export function CompanionClientsPanel({ readOnly }: { readOnly: boolean }) {
  const rc = useRegionCompanionT()
  const query = useQuery({ queryKey: companionQueryKeys.clients, queryFn: ({ signal }) => listCompanionClients(signal), retry: false })
  const clients = query.data ?? []
  return (
    <Part name={rc('clients.title')} count={clients.length || undefined} note={rc('clients.subtitle')} testId="companion-clients-panel">
      {query.isLoading ? <div className="grid gap-3 py-3" aria-busy="true"><Skeleton w="48%" h={14} /><Skeleton w="32%" h={11} /></div>
        : query.isError ? <p role="alert" className="weft-part-none">{rc('clients.loadError')} <button type="button" className="cursor-pointer text-[var(--signal)]" onClick={() => void query.refetch()}>{rc('clients.retry')}</button></p>
          : clients.length ? clients.map((client) => <ClientLine key={client.id} client={client} readOnly={readOnly} />)
            : <p className="weft-part-none" data-testid="companion-clients-empty">{rc('clients.empty')}</p>}
    </Part>
  )
}
