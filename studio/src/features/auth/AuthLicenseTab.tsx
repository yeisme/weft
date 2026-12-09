import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '../../components/ui/Button'
import { activateLicense, deactivateLicense, licenseQuery, startProTrial, type EntitlementsDTO } from '../../api/endpoints/license'
import { useAuthT } from '../../i18n/m16AuthCopy'
import { useUIStore } from '../../state/ui'
import { PlanCompareStrip } from './PlanCompareStrip'

const inputClass = 'w-full rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-2.5 py-2 font-mono text-xs text-[var(--ink)] outline-none focus:border-[var(--signal)]'

function StatusCard({ status, onDeactivate, onTrial, busy, hideTrialCta }: { status?: EntitlementsDTO; onDeactivate: () => void; onTrial: () => void; busy: boolean; hideTrialCta?: boolean }) {
  const t = useAuthT()
  if (!status) return <p className="text-xs text-[var(--ink-2)]">{t('error')}</p>
  if (status.tier === 'free') return <div className="rounded-[12px] border border-[var(--line)] bg-[var(--bg-well)] p-3"><p className="text-sm font-semibold">{t('licenseFree')}</p>{status.trial_used ? <p className="mt-1 text-[11px] text-[var(--ink-2)]">{t('trialEnded')}</p> : !hideTrialCta ? <Button size="xs" className="mt-3" disabled={busy} onClick={onTrial}>{t('startTrial')}</Button> : null}</div>
  if (status.tier === 'trial') return <div className="rounded-[12px] border border-[var(--star)]/45 bg-[var(--star-bg)] p-3"><p className="text-sm font-semibold">{t('licenseTrial')}</p><p className="mt-1 text-[11px] text-[var(--ink-2)]">{t('trialRemaining', { days: status.trial_days_left })}</p><p className="mt-2 text-[11px] text-[var(--ink-2)]">{t('upgradeOffline')}</p></div>
  const license = status.license
  const rawEdition = license?.edition?.toLowerCase()
  const edition = rawEdition === 'perpetual' ? t('perpetual') : rawEdition === 'subscription' ? t('subscription') : license?.edition || '—'
  return <div className="rounded-[12px] border border-[var(--line-strong)] bg-[var(--bg-surface)] p-3 shadow-[var(--shadow-card)]"><div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold">{t('licenseActive')}</p><span className="rounded-full bg-[var(--star-bg)] px-2 py-0.5 text-[10px] text-[var(--star)]">{status.tier}</span></div><dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[11px] text-[var(--ink-2)]"><dt>{t('holder')}</dt><dd>{license?.holder || '—'}</dd><dt>{t('plan')}</dt><dd>{license?.plan || '—'}</dd><dt>{t('edition')}</dt><dd>{edition}</dd><dt>{t('keyId')}</dt><dd className="break-all font-mono">{license?.key_id || '—'}</dd><dt>{t('seats')}</dt><dd>{license?.seats ?? '—'}</dd><dt>{t('expiry')}</dt><dd>{license?.expires_at ? new Date(license.expires_at).toLocaleDateString() : t('lifetime')}</dd></dl><button type="button" className="mt-3 inline-flex h-7 items-center rounded-[7px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] px-2.5 text-[11px] font-medium text-[var(--danger)] hover:opacity-85 disabled:opacity-50" disabled={busy} onClick={onDeactivate}>{t('deactivate')}</button></div>
}

export function AuthLicenseTab({ hideTrialCta = false }: { hideTrialCta?: boolean }) {
  const t = useAuthT(); const qc = useQueryClient(); const status = useQuery(licenseQuery); const pushToast = useUIStore((s) => s.pushToast)
  const [key, setKey] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState('')
  const run = async (action: () => Promise<EntitlementsDTO>, success: string, fallbackError?: string) => { setBusy(true); setError(''); try { await action(); await qc.invalidateQueries({ queryKey: licenseQuery.queryKey }); setKey(''); pushToast({ tone: 'success', title: success }) } catch (err) { setError(fallbackError ?? (err instanceof Error ? err.message : t('licenseError'))) } finally { setBusy(false) } }
  const submit = (event: FormEvent) => { event.preventDefault(); const trimmed = key.trim(); if (!/^WEFT-PRO\.[^.]+\.[^.]+$/.test(trimmed)) { setError(t('keyFormat')); return } void run(() => activateLicense(trimmed), t('activated'), t('licenseError')) }
  return <div className="grid gap-4"><StatusCard status={status.data} busy={busy} hideTrialCta={hideTrialCta} onTrial={() => void run(startProTrial, t('trialStarted'))} onDeactivate={() => void run(deactivateLicense, t('unbound'))} /><form onSubmit={submit} className="grid gap-2 rounded-[12px] border border-[var(--line)] bg-[var(--bg-surface)] p-3"><label className="text-xs font-semibold" htmlFor="weft-license-key">{t('licenseKey')}</label><textarea id="weft-license-key" className={inputClass} rows={3} value={key} onChange={(event) => setKey(event.target.value)} placeholder={t('licensePlaceholder')} spellCheck={false} /><Button type="submit" size="xs" variant="primary" disabled={busy || !key.trim()}>{t('activate')}</Button>{error && <p role="alert" className="text-[11px] text-[var(--danger)]">{error}</p>}</form><PlanCompareStrip /></div>
}
