import { useMemo } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUpRight, Sparkles } from 'lucide-react'
import { Link } from 'react-router-dom'
import { identityQuery } from '../../api/endpoints/auth'
import { licenseQuery, startProTrial } from '../../api/endpoints/license'
import { Modal } from '../../components/ui/Modal'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18n } from '../../i18n'
import { useAuthT } from '../../i18n/m16AuthCopy'
import { useUIStore, type AuthModalTab } from '../../state/ui'
import { AuthHeadlessTab } from './AuthHeadlessTab'
import { AuthLicenseTab } from './AuthLicenseTab'
import { AuthOAuthTab } from './AuthOAuthTab'

const reasonLabels: Record<string, { zh: string; en: string }> = {
  white_label_branding: { zh: '白标品牌', en: 'white-label branding' },
  remote_acp: { zh: '远程 ACP', en: 'remote ACP' },
  max_sync_peers: { zh: '多端同步设备数', en: 'multi-device sync peers' },
  max_research_watches: { zh: '研究监测数量', en: 'research watches' },
  max_workspaces: { zh: '工作区数量', en: 'workspaces' },
}

export function AuthModal() {
  const { locale } = useI18n()
  const t = useAuthT()
  const open = useUIStore((s) => s.authModal.open)
  const tab = useUIStore((s) => s.authModal.tab)
  const reasonFeature = useUIStore((s) => s.authModal.reasonFeature)
  const close = useUIStore((s) => s.closeAuthModal)
  const setTab = (next: AuthModalTab) => useUIStore.getState().openAuthModal(next, reasonFeature)
  const identity = useQuery(identityQuery).data
  const entitlements = useQuery(licenseQuery).data
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const signedIn = Boolean(identity?.user && identity.user.auth_kind !== 'local')
  const reason = useMemo(() => reasonFeature ? reasonLabels[reasonFeature] ?? { zh: t('unknownFeature'), en: t('unknownFeature') } : undefined, [reasonFeature, t])
  const reasonLabel = reason ? (locale === 'zh-CN' ? reason.zh : reason.en) : ''
  const showTrial = Boolean(reasonFeature && entitlements && !entitlements.pro_active && !entitlements.trial_used)
  const startTrial = async () => {
    try {
      await startProTrial()
      await qc.invalidateQueries({ queryKey: licenseQuery.queryKey })
      pushToast({ tone: 'success', title: t('trialStarted') })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : t('error') })
    }
  }
  const tabs = [
    { value: 'login' as const, label: t('loginTab') },
    { value: 'headless' as const, label: t('headlessTab') },
    { value: 'license' as const, label: t('licenseTab') },
  ]
  return <Modal open={open} onClose={close} title={t('title')} subtitle={t('subtitle')} widthClass="max-w-xl"><div className="grid min-w-0 gap-4"><SegmentedPill value={tab} onChange={setTab} options={tabs} size="sm" ariaLabel={t('title')} className="w-full justify-center" />{reason && <div className="rounded-[12px] border border-[var(--star)]/45 bg-[var(--star-bg)] p-3"><div className="flex items-start gap-2"><Sparkles className="mt-0.5 size-4 shrink-0 text-[var(--star)]" /><div className="min-w-0 flex-1"><p className="text-xs font-semibold">{t('reasonTitle')}</p><p className="mt-1 text-[11px] leading-relaxed text-[var(--ink-2)]">{t('reasonBody', { feature: reasonLabel })}</p>{showTrial && <button type="button" onClick={() => void startTrial()} className="mt-2 inline-flex min-h-8 items-center gap-1 rounded-[8px] bg-[var(--star)] px-2.5 text-[11px] font-semibold text-[var(--bg-surface)] hover:opacity-90">{t('trialNoLogin')}<ArrowUpRight className="size-3" /></button>}</div></div></div>}{tab === 'login' && <AuthOAuthTab />}{tab === 'headless' && <AuthHeadlessTab />}{tab === 'license' && <AuthLicenseTab hideTrialCta={showTrial} />}<div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3"><button type="button" onClick={close} className="min-h-8 rounded-[8px] px-2.5 text-[11px] font-medium text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]">{signedIn || entitlements?.pro_active ? t('close') : t('continueLocal')}</button><Link to="/sync" onClick={close} className="inline-flex min-h-8 items-center gap-1 rounded-[8px] px-2.5 text-[11px] font-medium text-[var(--signal)] hover:bg-[var(--bg-hover)]">{t('openSync')}<ArrowUpRight className="size-3" /></Link></div></div></Modal>
}
