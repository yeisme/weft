import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { KeyRound, Lock, ShieldCheck } from 'lucide-react'
import { isWeftAPIError } from '../../api/client'
import { createAuthSession } from '../../api/endpoints/auth'
import type { AuthStatusResponse } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { Button } from './Button'
import { Modal } from './Modal'

interface AuthBannerProps {
  authStatus?: AuthStatusResponse
}

export function AuthBanner({ authStatus }: AuthBannerProps) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const setAuthLocked = useUIStore((s) => s.setAuthLocked)

  const [modalOpen, setModalOpen] = useState(false)
  const [token, setToken] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  if (!authStatus?.auth_required || authStatus.authenticated) {
    return null
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = token.trim()
    if (!trimmed) return
    setSubmitting(true)
    setError('')
    try {
      const next = await createAuthSession({ token: trimmed })
      if (next.authenticated) {
        setAuthLocked(false)
        setToken('')
        setModalOpen(false)
        await qc.invalidateQueries()
        pushToast({
          tone: 'success',
          title: t('auth.unlockedToast'),
          description: t('auth.unlockedToastDesc'),
        })
      } else {
        setError(t('auth.invalidToken'))
      }
    } catch (err) {
      if (isWeftAPIError(err) && (err.status === 401 || err.status === 403)) {
        setError(t('auth.invalidToken'))
      } else {
        setError(err instanceof Error ? err.message : t('auth.invalidToken'))
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <div
        role="status"
        data-testid="auth-session-banner"
        className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--amber-border)] bg-[var(--amber-bg)] px-4 py-1.5 text-xs"
      >
        <div className="flex min-w-0 items-center gap-2 text-[var(--amber)]">
          <Lock className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate font-medium">{t('auth.bannerText')}</span>
        </div>
        <Button
          size="xs"
          variant="secondary"
          onClick={() => {
            setError('')
            setModalOpen(true)
          }}
          className="shrink-0 border-[var(--amber-border)]"
        >
          <KeyRound className="h-3 w-3" />
          {t('auth.unlockBtn')}
        </Button>
      </div>

      <Modal
        open={modalOpen}
        onClose={() => !submitting && setModalOpen(false)}
        title={
          <span className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[var(--amber)]" />
            {t('auth.modalTitle')}
          </span>
        }
        subtitle={t('auth.modalSubtitle')}
        widthClass="max-w-md"
      >
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3 text-xs">
          <label className="block space-y-1.5">
            <span className="font-medium text-[var(--text-secondary)]">
              {t('auth.tokenLabel')}
            </span>
            <input
              type="password"
              autoFocus
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder={t('auth.tokenPlaceholder')}
              className="h-8 w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] px-2.5 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
          </label>

          {error && (
            <div
              role="alert"
              className="rounded-md border border-[var(--danger-border)] bg-[var(--danger-bg)] px-2.5 py-2 text-[11px] text-[var(--danger)]"
            >
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-[var(--border-hairline)] pt-3">
            <Button
              variant="ghost"
              disabled={submitting}
              onClick={() => setModalOpen(false)}
            >
              {t('library.cancel')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={submitting || !token.trim()}
            >
              <KeyRound className="h-3.5 w-3.5" />
              {submitting ? t('auth.unlocking') : t('auth.unlockSubmit')}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  )
}
