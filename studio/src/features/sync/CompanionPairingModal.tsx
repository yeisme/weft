import { useCallback, useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { TriangleAlert } from 'lucide-react'
import {
  approveCompanionPairing,
  companionQueryKeys,
  denyCompanionPairing,
} from '../../api/endpoints/companion'
import { subscribeCompanionPairingSSE, type CompanionPairRequestedEventDTO } from '../../api/sse'
import { formatActionError } from '../../api/errorMessage'
import { Say, SetRow } from '../../components/page/Part'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { useRegionCompanionT } from '../../i18n/regionCompanionCopy'
import { useUIStore } from '../../state/ui'
import { formatCompanionKindLabel, formatCompanionScopeLabel } from './companionLabels'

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
    <Modal open onClose={() => { if (!busy) void handleDeny() }} title={rc('pair.title')} subtitle={queuedCount > 0 ? rc('pair.queueCount', { count: queuedCount }) : undefined} widthClass="max-w-md">
      <div data-testid="companion-pairing-modal">
        <div className="pb-5 text-center">
          <p className="text-[13px] leading-5 text-pretty text-[var(--ink-2)]">{rc('pair.subtitle')}</p>
          <p data-testid="companion-pairing-code" className="mt-4 font-mono text-[34px] leading-[44px] font-medium tracking-[.16em] text-[var(--ink)] tabular-nums">{formatCodeDisplay(challenge.code)}</p>
          <p data-testid="companion-pairing-expiry" className={`mt-1 text-[12px] leading-[18px] tabular-nums ${expired ? 'text-[var(--danger)]' : 'text-[var(--ink-3)]'}`}>{expired ? rc('pair.expired') : rc('pair.expiresIn', { time: timeLabel })}</p>
        </div>
        <div className="border-t border-[var(--line)]">
          <SetRow name={rc('pair.clientLabel')}><span className="text-[var(--ink)]">{challenge.name}</span></SetRow>
          <SetRow name={rc('pair.kindLabel')}>{formatCompanionKindLabel(rc, challenge.kind)}</SetRow>
          <SetRow name={rc('pair.originLabel')}><code className="truncate text-[12px]">{boundOrigin || rc('pair.originLoopback')}</code></SetRow>
          <SetRow name={rc('pair.scopesLabel')}>{scopes.map((scope) => formatCompanionScopeLabel(rc, scope)).join(' · ')}</SetRow>
        </div>
        {readOnly && <Say role="status" tone="warn" icon={<TriangleAlert size={16} />}>{rc('pair.readOnlyNotice')}</Say>}
        {error && <Say role="alert" tone="bad" testId="companion-pairing-error">{error}</Say>}
        <div className="mt-5 flex justify-end gap-2">
          <Button data-testid="companion-pair-deny" disabled={busy !== null} onClick={() => void handleDeny()}>{busy === 'deny' ? rc('pair.denying') : rc('pair.deny')}</Button>
          <Button variant="primary" data-testid="companion-pair-approve" disabled={readOnly || expired || busy !== null} onClick={() => void handleApprove()}>{busy === 'approve' ? rc('pair.approving') : rc('pair.approve')}</Button>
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
