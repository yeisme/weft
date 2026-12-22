import { useCallback, useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Check, Clock, Globe, KeyRound, ShieldAlert, ShieldCheck, X } from 'lucide-react'
import {
  approveCompanionPairing,
  companionQueryKeys,
  denyCompanionPairing,
} from '../../api/endpoints/companion'
import { subscribeCompanionPairingSSE, type CompanionPairRequestedEventDTO } from '../../api/sse'
import { formatActionError } from '../../api/errorMessage'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { useRegionCompanionT, type RegionCompanionKey } from '../../i18n/regionCompanionCopy'
import { useUIStore } from '../../state/ui'

export interface CompanionPairingChallenge {
  challenge_id: string
  code: string
  name: string
  kind?: string
  allowed_origin?: string
  origin?: string
  scopes?: string[]
  expires_at: string
  created_at?: string
}

export function formatCompanionKindLabel(
  rc: (key: RegionCompanionKey) => string,
  kind?: string,
): string {
  switch ((kind ?? '').toLowerCase()) {
    case 'clipper':
      return rc('companion.kind.clipper')
    case 'raycast':
      return rc('companion.kind.raycast')
    case 'shortcuts':
      return rc('companion.kind.shortcuts')
    default:
      return rc('companion.kind.custom')
  }
}

export function formatCompanionScopeLabel(
  rc: (key: RegionCompanionKey) => string,
  scope: string,
): string {
  switch (scope.toLowerCase()) {
    case 'read':
      return rc('companion.scope.read')
    case 'capture':
      return rc('companion.scope.capture')
    case 'tag':
      return rc('companion.scope.tag')
    case 'full':
      return rc('companion.scope.full')
    default:
      return scope
  }
}

function formatCodeDisplay(code: string): string {
  const digits = code.replace(/\s+/g, '')
  return digits.length === 6 ? `${digits.slice(0, 3)} ${digits.slice(3)}` : code
}

export interface CompanionPairingModalProps {
  challenge: CompanionPairingChallenge | null
  queuedCount?: number
  readOnly?: boolean
  onDone: () => void
}

/**
 * Approval dialog for incoming 6-digit loopback Companion Pairing challenges.
 * Displays client identity, bound origin, localized permission scopes, and countdown timer.
 */
export function CompanionPairingModal({
  challenge,
  queuedCount = 0,
  readOnly = false,
  onDone,
}: CompanionPairingModalProps) {
  const rc = useRegionCompanionT()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const [now, setNow] = useState(Date.now)
  const [busy, setBusy] = useState<'approve' | 'deny' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const expiresMs = challenge ? Date.parse(challenge.expires_at) : 0
  const remainingSec = challenge
    ? Number.isFinite(expiresMs)
      ? Math.max(0, Math.ceil((expiresMs - now) / 1000))
      : 120
    : 0
  const expired = Boolean(challenge) && Number.isFinite(expiresMs) && remainingSec <= 0

  useEffect(() => {
    if (!challenge || expired) return
    const timer = window.setTimeout(() => setNow(Date.now()), 1000)
    return () => window.clearTimeout(timer)
  }, [challenge, expired, now])

  if (!challenge) return null

  const boundOrigin = challenge.allowed_origin || challenge.origin || ''
  const scopes = challenge.scopes && challenge.scopes.length > 0 ? challenge.scopes : ['read', 'capture']
  const timeLabel = `${Math.floor(remainingSec / 60)}:${String(remainingSec % 60).padStart(2, '0')}`

  const handleApprove = async () => {
    if (busy || readOnly || expired) return
    setBusy('approve')
    setError(null)
    try {
      await approveCompanionPairing(challenge.challenge_id, {
        code: challenge.code,
        scopes,
        approved: true,
      })
      void qc.invalidateQueries({ queryKey: companionQueryKeys.clients })
      pushToast({ tone: 'success', title: rc('pair.approvedToast', { name: challenge.name }) })
      onDone()
    } catch (err) {
      setError(formatActionError(err, rc('pair.failed')).title)
    } finally {
      setBusy(null)
    }
  }

  const handleDeny = async () => {
    if (busy) return
    setBusy('deny')
    setError(null)
    try {
      await denyCompanionPairing(challenge.challenge_id).catch(() => undefined)
      pushToast({ tone: 'info', title: rc('pair.deniedToast', { name: challenge.name }) })
      onDone()
    } finally {
      setBusy(null)
    }
  }

  return (
    <Modal
      open
      onClose={() => {
        if (!busy) void handleDeny()
      }}
      title={
        <span className="inline-flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-[var(--signal)]" />
          <span>{rc('pair.title')}</span>
          {queuedCount > 0 && (
            <Badge tone="neutral">{rc('pair.queueCount', { count: queuedCount })}</Badge>
          )}
        </span>
      }
      subtitle={rc('pair.subtitle')}
      widthClass="max-w-md"
    >
      <div data-testid="companion-pairing-modal" className="space-y-4">
        <div className="rounded-[var(--radius-control,10px)] border border-[var(--line)] bg-[var(--bg-well)] px-4 py-3.5 text-center">
          <div className="text-[11px] font-medium text-[var(--ink-3)]">{rc('pair.codeLabel')}</div>
          <div
            data-testid="companion-pairing-code"
            className="mt-1 font-mono text-3xl font-semibold tracking-[0.22em] text-[var(--ink)] tabular-nums"
          >
            {formatCodeDisplay(challenge.code)}
          </div>
          <div
            data-testid="companion-pairing-expiry"
            className={`mt-1.5 inline-flex items-center gap-1 text-[11px] tabular-nums ${
              expired ? 'text-[var(--danger)]' : 'text-[var(--ink-2)]'
            }`}
          >
            <Clock className="h-3 w-3" />
            <span>{expired ? rc('pair.expired') : rc('pair.expiresIn', { time: timeLabel })}</span>
          </div>
        </div>

        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-xs">
          <dt className="text-[var(--ink-3)]">{rc('pair.clientLabel')}</dt>
          <dd className="font-semibold text-[var(--ink)]">{challenge.name}</dd>

          <dt className="text-[var(--ink-3)]">{rc('pair.kindLabel')}</dt>
          <dd className="text-[var(--ink-2)]">{formatCompanionKindLabel(rc, challenge.kind)}</dd>

          <dt className="text-[var(--ink-3)]">{rc('pair.originLabel')}</dt>
          <dd className="flex min-w-0 items-center gap-1.5 text-[var(--ink-2)]">
            <Globe className="h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]" />
            <span className="truncate font-mono text-[11px]">
              {boundOrigin || rc('pair.originLoopback')}
            </span>
          </dd>

          <dt className="text-[var(--ink-3)]">{rc('pair.scopesLabel')}</dt>
          <dd className="flex flex-wrap gap-1">
            {scopes.map((scope) => (
              <span
                key={scope}
                className="inline-flex items-center gap-1 rounded-[var(--radius-chip,6px)] bg-[var(--bg-well)] px-2 py-0.5 text-[11px] text-[var(--ink)]"
              >
                <ShieldCheck className="h-3 w-3 text-[var(--ok)]" />
                <span>{formatCompanionScopeLabel(rc, scope)}</span>
              </span>
            ))}
          </dd>
        </dl>

        {readOnly && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-[var(--radius-control,10px)] bg-[var(--star-bg)] px-3 py-2 text-xs text-[var(--star)]"
          >
            <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
            <span>{rc('pair.readOnlyNotice')}</span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            data-testid="companion-pairing-error"
            className="rounded-[var(--radius-control,10px)] border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger)]"
          >
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-[var(--line)] pt-3.5">
          <Button
            type="button"
            variant="ghost"
            size="md"
            data-testid="companion-pair-deny"
            disabled={busy !== null}
            onClick={() => void handleDeny()}
          >
            <X className="h-3.5 w-3.5" />
            <span>{busy === 'deny' ? rc('pair.denying') : rc('pair.deny')}</span>
          </Button>
          <Button
            type="button"
            variant="primary"
            size="md"
            data-testid="companion-pair-approve"
            disabled={readOnly || expired || busy !== null}
            onClick={() => void handleApprove()}
          >
            <Check className="h-3.5 w-3.5" />
            <span>{busy === 'approve' ? rc('pair.approving') : rc('pair.approve')}</span>
          </Button>
        </div>
      </div>
    </Modal>
  )
}

/**
 * Global shell listener mounted once in AppShell.tsx.
 * Subscribes to SSE `companion.pair_requested` events and queues approval modals.
 */
export function CompanionPairingListener() {
  const readOnly = useUIStore((s) => s.daemonReadonly || s.authLocked)
  const [queue, setQueue] = useState<CompanionPairingChallenge[]>([])

  const enqueue = useCallback((payload: CompanionPairRequestedEventDTO) => {
    if (!payload?.challenge_id || !payload.code) return
    setQueue((prev) => {
      if (prev.some((item) => item.challenge_id === payload.challenge_id)) return prev
      return [...prev, payload]
    })
  }, [])

  useEffect(() => {
    const offSSE = subscribeCompanionPairingSSE(enqueue)
    const onCustom = (evt: Event) => {
      const detail = (evt as CustomEvent<CompanionPairRequestedEventDTO>).detail
      if (detail) enqueue(detail)
    }
    window.addEventListener('weft:companion-pair-requested', onCustom)
    return () => {
      offSSE()
      window.removeEventListener('weft:companion-pair-requested', onCustom)
    }
  }, [enqueue])

  const active = queue[0] ?? null
  if (!active) return null

  return (
    <CompanionPairingModal
      key={active.challenge_id}
      challenge={active}
      queuedCount={Math.max(0, queue.length - 1)}
      readOnly={readOnly}
      onDone={() => setQueue((prev) => prev.slice(1))}
    />
  )
}
