import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUpRight, Check, Chrome, CircleUserRound, Cloud, Github, Languages, ShieldCheck } from 'lucide-react'
import {
  claimLocalVault, identityQuery, providersQuery, saveProvider, startOAuth,
  type IdentityDTO, type OAuthKind, type OAuthProviderDTO,
} from '../../api/endpoints/auth'
import { Button } from '../../components/ui/Button'
import { useAuthT, type AuthCopyKey } from '../../i18n/m16AuthCopy'
import { useUIStore } from '../../state/ui'

const providerOrder: OAuthKind[] = ['github', 'google', 'feishu', 'oidc']
const providerIcon: Record<OAuthKind, typeof Github> = { github: Github, google: Chrome, feishu: Languages, oidc: Cloud }
const inputClass = 'h-8 w-full rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--signal)]'

function safeHttpUrl(value: string): URL | null {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null
  } catch {
    return null
  }
}

function IdentitySummary({ data }: { data?: IdentityDTO }) {
  const t = useAuthT()
  if (!data?.user) return <p className="text-xs text-[var(--ink-2)]">{t('identityHint')}</p>
  const signedIn = data.user.auth_kind !== 'local'
  return (
    <div className="flex items-center gap-3 rounded-[12px] border border-[var(--line)] bg-[var(--bg-well)] p-3">
      {data.user.avatar_url ? <img src={data.user.avatar_url} alt="" className="size-9 rounded-full object-cover" referrerPolicy="no-referrer" /> : <CircleUserRound className="size-9 text-[var(--ink-2)]" strokeWidth={1.3} />}
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-[var(--ink)]">{data.user.display_name}</p>
        <p className="text-[11px] text-[var(--ink-2)]">{signedIn ? t('identitySignedIn', { provider: t(data.user.auth_kind as AuthCopyKey) }) : t('identityLocal')}</p>
      </div>
    </div>
  )
}

function ProviderCard({ config, readOnly }: { config: OAuthProviderDTO; readOnly?: boolean }) {
  const t = useAuthT()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const [setupOpen, setSetupOpen] = useState(false)
  const [loginUrl, setLoginUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const Icon = providerIcon[config.provider]
  const name = t(config.provider)
  const defaultRedirect = `${typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:18990'}/api/v1/auth/oauth/${config.provider}/callback`
  const [fields, setFields] = useState({ clientId: config.client_id, secret: '', redirect: config.redirect_uri || defaultRedirect, issuer: config.issuer_url || '' })
  const update = (key: keyof typeof fields, value: string) => setFields((current) => ({ ...current, [key]: value }))
  const save = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true); setError('')
    try {
      await saveProvider(config.provider, {
        client_id: fields.clientId.trim(), redirect_uri: fields.redirect.trim(), enabled: true,
        ...(fields.secret && { client_secret: fields.secret }), ...(config.provider === 'oidc' && { issuer_url: fields.issuer.trim() }),
      })
      setFields((current) => ({ ...current, secret: '' })); setSetupOpen(false)
      await qc.invalidateQueries({ queryKey: providersQuery.queryKey }); pushToast({ tone: 'success', title: t('saved') })
    } catch (err) { setError(err instanceof Error ? err.message : t('error')) } finally { setBusy(false) }
  }
  const login = async () => {
    setBusy(true); setError(''); setLoginUrl('')
    try {
      const result = await startOAuth(config.provider)
      if (!safeHttpUrl(result.authorize_url) || result.code_challenge_method !== 'S256') throw new Error(t('invalidLogin'))
      setLoginUrl(result.authorize_url)
    } catch (err) { setError(err instanceof Error ? err.message : t('error')) } finally { setBusy(false) }
  }
  return (
    <section aria-label={name} className="rounded-[12px] border border-[var(--line)] bg-[var(--bg-surface)] p-3">
      <div className="flex items-center gap-2">
        <span className="flex size-7 items-center justify-center rounded-[8px] bg-[var(--bg-well)] text-[var(--ink)]"><Icon className="size-4" strokeWidth={1.7} /></span>
        <div className="min-w-0 flex-1"><h3 className="text-xs font-semibold">{name}</h3><p className="text-[10px] text-[var(--ink-3)]">{config.enabled ? t('enabled') : t('disabled')}</p></div>
        {config.enabled && <Check className="size-3.5 text-[var(--ok)]" />}
      </div>
      {config.provider === 'oidc' && <p className="mt-2 text-[11px] text-[var(--ink-2)]">{t('oidcHelp')}</p>}
      <button type="button" onClick={() => setSetupOpen((open) => !open)} className="mt-2 text-[11px] font-medium text-[var(--signal)] hover:underline">{t('configure')}</button>
      {setupOpen && <form onSubmit={(event) => void save(event)} className="mt-2 grid gap-2 rounded-[10px] bg-[var(--bg-well)] p-2.5">
        <label className="grid gap-1 text-[10px] text-[var(--ink-2)]">{t('clientId')}<input className={inputClass} value={fields.clientId} onChange={(event) => update('clientId', event.target.value)} required /></label>
        <label className="grid gap-1 text-[10px] text-[var(--ink-2)]">{t('clientSecret')}<input className={inputClass} type="password" value={fields.secret} onChange={(event) => update('secret', event.target.value)} placeholder={config.has_secret ? '••••••••' : undefined} /></label>
        {config.provider === 'oidc' && <label className="grid gap-1 text-[10px] text-[var(--ink-2)]">{t('issuerUrl')}<input className={inputClass} type="url" value={fields.issuer} onChange={(event) => update('issuer', event.target.value)} required /></label>}
        <label className="grid gap-1 text-[10px] text-[var(--ink-2)]">{t('redirectUri')}<input className={inputClass} type="url" value={fields.redirect} onChange={(event) => update('redirect', event.target.value)} required /></label>
        <Button type="submit" size="xs" disabled={busy || readOnly}>{t('save')}</Button>
      </form>}
      {config.enabled && <Button size="xs" className="mt-2" disabled={busy || readOnly} onClick={() => void login()}>{t('signIn')}</Button>}
      {loginUrl && <a href={loginUrl} rel="noreferrer" className="mt-2 flex items-center gap-1 text-[11px] text-[var(--signal)] underline">{t('continueProvider', { provider: name })}<ArrowUpRight className="size-3" /></a>}
      {error && <p role="alert" className="mt-2 text-[11px] text-[var(--danger)]">{error}</p>}
    </section>
  )
}

function LocalClaimCard({ identity }: { identity?: IdentityDTO }) {
  const t = useAuthT(); const qc = useQueryClient(); const pushToast = useUIStore((s) => s.pushToast)
  const [busy, setBusy] = useState(false); const [result, setResult] = useState<string>('')
  if (!identity?.user || identity.user.auth_kind === 'local' || !identity.has_unclaimed_local) return null
  const claim = async () => {
    setBusy(true)
    try {
      const response = await claimLocalVault(); setResult(t('claimCounts', { workspaces: response.claim.migrated_workspaces, devices: response.claim.migrated_devices, oplog: response.claim.migrated_oplog })); await qc.invalidateQueries({ queryKey: identityQuery.queryKey }); pushToast({ tone: 'success', title: t('claimSuccess') })
    } catch (err) { pushToast({ tone: 'error', title: err instanceof Error ? err.message : t('error') }) } finally { setBusy(false) }
  }
  return <section className="rounded-[12px] border border-[var(--star)]/45 bg-[var(--star-bg)] p-3"><div className="flex items-start gap-2"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-[var(--star)]" /><div className="min-w-0"><h3 className="text-xs font-semibold">{t('localClaimTitle')}</h3><p className="mt-1 text-[11px] text-[var(--ink-2)]">{t('localClaimBody')}</p></div></div><Button size="xs" className="mt-3" disabled={busy} onClick={() => void claim()}>{t('claimLocal')}</Button>{result && <p role="status" className="mt-2 text-[11px] text-[var(--ok)]">{result}</p>}</section>
}

export function AuthOAuthTab({ readOnly = false }: { readOnly?: boolean }) {
  const identity = useQuery(identityQuery); const providers = useQuery(providersQuery); const t = useAuthT()
  return <div className="grid gap-3"><IdentitySummary data={identity.data} /><p className="text-[11px] text-[var(--ink-2)]">{t('identityHint')}</p><LocalClaimCard identity={identity.data} /><div className="grid items-start gap-2 sm:grid-cols-2">{providerOrder.map((kind) => { const config = (providers.data?.providers ?? []).find((item) => item.provider === kind) ?? { provider: kind, enabled: false, client_id: '', redirect_uri: '', has_secret: false }; return <ProviderCard key={kind} config={config} readOnly={readOnly} /> })}</div></div>
}
