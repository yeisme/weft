import { ArrowUpRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Modal } from '../../components/ui/Modal'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useAuthT } from '../../i18n/m16AuthCopy'
import { useUIStore } from '../../state/ui'
import { AuthHeadlessTab } from './AuthHeadlessTab'
import { AuthOAuthTab } from './AuthOAuthTab'

export function AuthModal() {
  const t = useAuthT()
  const open = useUIStore((s) => s.authModal.open)
  const tab = useUIStore((s) => s.authModal.tab === 'headless' ? 'headless' : 'login')
  const close = useUIStore((s) => s.closeAuthModal)
  const setTab = (next: 'login' | 'headless') => useUIStore.getState().openAuthModal(next)
  return (
    <Modal open={open} onClose={close} title={t('title')} subtitle={t('subtitle')} widthClass="max-w-xl">
      <div className="weft-auth-panel grid min-w-0 gap-4">
        <SegmentedPill
          value={tab}
          onChange={setTab}
          fullWidth
          options={[{ value: 'login' as const, label: t('loginTab') }, { value: 'headless' as const, label: t('headlessTab') }]}
          size="sm"
          ariaLabel={t('title')}
        />
        {tab === 'login' ? <AuthOAuthTab /> : <AuthHeadlessTab />}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
          <button type="button" onClick={close} className="min-h-8 rounded-[8px] px-2 text-[11px] font-medium text-[var(--ink-2)] hover:bg-[var(--bg-hover)]">
            {t('continueLocal')}
          </button>
          <Link to="/settings/account" onClick={close} className="inline-flex min-h-8 items-center gap-1 rounded-[8px] px-2 text-[11px] font-medium text-[var(--signal)] hover:bg-[var(--bg-hover)]">
            {t('openSync')}
            <ArrowUpRight className="size-3" />
          </Link>
        </div>
      </div>
    </Modal>
  )
}
