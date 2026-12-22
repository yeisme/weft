import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Globe, KeyRound, Puzzle, ShieldOff, Terminal } from 'lucide-react'
import {
  companionQueryKeys,
  listCompanionClients,
  revokeCompanionClient,
} from '../../api/endpoints/companion'
import type { CompanionClientDTO } from '../../api/types.gen'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Skeleton } from '../../components/ui/Skeleton'
import { useI18n } from '../../i18n'
import { useRegionCompanionT } from '../../i18n/regionCompanionCopy'
import { formatCompanionKindLabel, formatCompanionScopeLabel } from './CompanionPairingModal'
import { Card, metaClass, useSyncAction } from './syncControls'

function ClientIcon({ kind }: { kind?: string }) {
  switch ((kind ?? '').toLowerCase()) {
    case 'clipper':
      return <Puzzle size={15} strokeWidth={1.6} />
    case 'raycast':
    case 'shortcuts':
      return <Terminal size={15} strokeWidth={1.6} />
    default:
      return <KeyRound size={15} strokeWidth={1.6} />
  }
}

function CompanionClientRow({
  client,
  readOnly,
}: {
  client: CompanionClientDTO
  readOnly: boolean
}) {
  const { locale } = useI18n()
  const rc = useRegionCompanionT()
  const qc = useQueryClient()
  const action = useSyncAction()
  const [revoking, setRevoking] = useState(false)
  const isRevoked = Boolean(client.revoked_at)
  const disabled = readOnly || isRevoked || revoking || action.isPending

  const handleRevoke = () => {
    setRevoking(true)
    action.mutate(async () => {
      try {
        await revokeCompanionClient(client.id)
        await qc.invalidateQueries({ queryKey: companionQueryKeys.clients })
        return rc('clients.revokedToast', { name: client.name })
      } finally {
        setRevoking(false)
      }
    })
  }

  return (
    <li
      data-testid={`companion-client-row-${client.id}`}
      className="flex flex-wrap items-start justify-between gap-3 border-t border-[var(--line)] py-3 first:border-t-0"
    >
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-control-sm,8px)] bg-[var(--bg-well)] text-[var(--ink)]">
          <ClientIcon kind={client.kind} />
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <strong className="truncate text-sm font-semibold text-[var(--ink)]">{client.name}</strong>
            <Badge tone={isRevoked ? 'danger' : 'ok'} dot>
              {rc(isRevoked ? 'clients.revoked' : 'clients.active')}
            </Badge>
            <span className="text-[11px] text-[var(--ink-3)]">
              {formatCompanionKindLabel(rc, client.kind)}
            </span>
          </div>

          {client.allowed_origin && (
            <div className="flex items-center gap-1.5 font-mono text-[11px] text-[var(--ink-2)]">
              <Globe size={12} className="shrink-0 text-[var(--ink-3)]" />
              <span className="truncate">{client.allowed_origin}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1">
            {(client.scopes ?? []).map((scope) => (
              <span
                key={scope}
                className="rounded-[var(--radius-chip,6px)] bg-[var(--bg-well)] px-1.5 py-0.5 text-[11px] text-[var(--ink-2)]"
              >
                {formatCompanionScopeLabel(rc, scope)}
              </span>
            ))}
          </div>

          <p className={`${metaClass} tabular-nums`}>
            {client.last_used_at
              ? rc('clients.lastUsed', { time: new Date(client.last_used_at).toLocaleString(locale) })
              : rc('clients.neverUsed')}
            {client.created_at ? ` · ${rc('clients.pairedAt', { date: client.created_at.slice(0, 10) })}` : ''}
          </p>
        </div>
      </div>

      {!isRevoked && (
        <Button
          type="button"
          size="sm"
          variant="danger"
          data-testid={`companion-revoke-${client.id}`}
          disabled={disabled}
          onClick={handleRevoke}
        >
          <ShieldOff size={13} />
          <span>{revoking ? rc('clients.revoking') : rc('clients.revoke')}</span>
        </Button>
      )}
    </li>
  )
}

export function CompanionClientsPanel({ readOnly }: { readOnly: boolean }) {
  const rc = useRegionCompanionT()
  const clientsQuery = useQuery({
    queryKey: companionQueryKeys.clients,
    queryFn: ({ signal }) => listCompanionClients(signal),
    retry: false,
  })

  const clients = clientsQuery.data ?? []

  return (
    <Card title={rc('clients.title')}>
      <div data-testid="companion-clients-panel" className="space-y-3">
        <p className={metaClass}>{rc('clients.subtitle')}</p>

        {clientsQuery.isLoading ? (
          <div className="space-y-2 py-2" aria-busy="true">
            <Skeleton className="h-12 w-full rounded-[var(--radius-control,10px)]" />
            <Skeleton className="h-12 w-full rounded-[var(--radius-control,10px)]" />
          </div>
        ) : clientsQuery.isError ? (
          <div role="alert" className="flex items-center justify-between gap-3 py-2 text-xs text-[var(--danger)]">
            <span>{rc('clients.loadError')}</span>
            <Button size="xs" variant="secondary" onClick={() => void clientsQuery.refetch()}>
              {rc('clients.retry')}
            </Button>
          </div>
        ) : clients.length === 0 ? (
          <p data-testid="companion-clients-empty" className={metaClass}>
            {rc('clients.empty')}
          </p>
        ) : (
          <ul className="border-t border-[var(--line)]">
            {clients.map((client) => (
              <CompanionClientRow key={client.id} client={client} readOnly={readOnly} />
            ))}
          </ul>
        )}
      </div>
    </Card>
  )
}
