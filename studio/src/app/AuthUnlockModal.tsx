import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { setSessionToken } from '../api/client'
import { createAuthSession } from '../api/endpoints/auth'
import { formatActionError } from '../api/errorMessage'
import { Button } from '../components/ui/Button'
import { PasswordInput } from '../components/ui/Input'
import { Modal } from '../components/ui/Modal'
import { useI18n } from '../i18n'
import { queryKeys } from '../state/queryClient'
import { useUIStore } from '../state/ui'

export function AuthUnlockModal() {
  const { t } = useI18n()
  const qc = useQueryClient()
  const authLocked = useUIStore((s) => s.authLocked)
  const setAuthLocked = useUIStore((s) => s.setAuthLocked)
  const pushToast = useUIStore((s) => s.pushToast)

  const [tokenInput, setTokenInput] = useState('')
  const [unlocking, setUnlocking] = useState(false)

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!tokenInput.trim() || unlocking) return
    setUnlocking(true)
    try {
      const status = await createAuthSession({ token: tokenInput.trim() })
      setSessionToken(tokenInput.trim())
      setTokenInput('')
      setAuthLocked(Boolean(status.auth_required && !status.authenticated))
      void qc.invalidateQueries()
      void qc.invalidateQueries({ queryKey: queryKeys.authStatus })
      pushToast({ tone: 'success', title: t('common.saved') })
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    } finally {
      setUnlocking(false)
    }
  }

  return (
    <Modal
      open={authLocked}
      onClose={() => setAuthLocked(false)}
      title={t('auth.title')}
      subtitle={t('auth.desc')}
      widthClass="max-w-sm"
    >
      <form onSubmit={(e) => void handleUnlock(e)} className="space-y-3">
        <PasswordInput
          size="lg"
          mono
          value={tokenInput}
          onChange={(e) => setTokenInput(e.target.value)}
          placeholder={t('auth.placeholder')}
        />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setAuthLocked(false)}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="primary" loading={unlocking}>
            {t('auth.unlock')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
