import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUpRight, Check, Chrome, CircleUserRound, Cloud, Copy, Github, Languages, Plus } from 'lucide-react'
import {
  claimLocalVault, createUser, createWorkspace, identityQuery, logoutAuthSession, providersQuery, saveProvider, startOAuth, switchUser, switchWorkspace,
  type IdentityDTO, type OAuthKind, type OAuthProviderDTO,
} from '../../api/endpoints/auth'
import { Part, SetRow } from '../../components/page/Part'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Modal } from '../../components/ui/Modal'
import { Switch } from '../../components/ui/Switch'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { sayName } from './firstNames'
import { Field, httpUrl, QueryMessage, useSyncAction } from './syncControls'

const KINDS: OAuthKind[] = ['github', 'google', 'feishu', 'oidc']
const SIGNS: Record<OAuthKind, typeof Github> = { github: Github, google: Chrome, feishu: Languages, oidc: Cloud }

/** A name is all that a new profile or workspace needs. */
function NameModal({ title, busy, onSave, onClose }: { title: string; busy: boolean; onSave: (name: string) => void; onClose: () => void }) {
  const { t } = useI18n()
  const [name, setName] = useState('')
  return (
    <Modal open onClose={onClose} title={title} widthClass="max-w-sm">
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (name.trim()) onSave(name.trim()) }}>
        <Field label={title} value={name} onChange={(e) => setName(e.target.value)} autoFocus required />
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" disabled={busy || !name.trim()}>{t('common.create')}</Button>
        </div>
      </form>
    </Modal>
  )
}

function Identity({ data, readOnly }: { data: IdentityDTO; readOnly: boolean }) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const action = useSyncAction()
  const [naming, setNaming] = useState<'user' | 'workspace' | null>(null)
  const signedIn = data.user.auth_kind !== 'local'
  const disabled = readOnly || action.isPending
  const name = sayName(data.user.display_name, zh) || t('sync.localCreator')
  const change = (work: () => Promise<unknown>) => action.mutate(async () => { await work(); await qc.resetQueries() })
  const create = (value: string) => action.mutate(async () => {
    await (naming === 'user' ? createUser(value) : createWorkspace(value))
    setNaming(null)
    await qc.invalidateQueries({ queryKey: identityQuery.queryKey })
    return t('common.saved')
  })

  return (
    <Part name={zh ? '你' : 'You'}>
      <div className="weft-line" data-tall="" data-still="" data-testid="sync-identity-summary">
        <span className="weft-who-face">{data.user.avatar_url ? <img src={data.user.avatar_url} alt="" referrerPolicy="no-referrer" /> : <CircleUserRound size={18} strokeWidth={1.6} />}</span>
        <div className="weft-line-words">
          <b role="heading" aria-level={3}>{name}</b>
          <small>{signedIn ? t('sync.signedIn', { provider: t(`sync.${data.user.auth_kind}`) }) : t('sync.localProfile')}</small>
        </div>
        {signedIn && <Button size="sm" disabled={action.isPending} onClick={() => change(logoutAuthSession)}>{t('sync.logout')}</Button>}
      </div>
      {signedIn && data.has_unclaimed_local && (
        <SetRow name={zh ? '登录以前收的东西' : 'What was here before you signed in'} help={zh ? '还记在这台电脑名下，可以归到这个账号里。' : 'It still belongs to this computer. It can become part of this account.'}>
          <Button size="sm" data-testid="claim-local-btn" disabled={disabled} onClick={() => change(claimLocalVault)}>{zh ? '归到我的账号' : 'Add it to my account'}</Button>
        </SetRow>
      )}
      <SetRow name={t('sync.activeUser')} help={zh ? '同一台电脑可以有几个人用，各看各的。' : 'Several people can use one computer, each with their own view.'}>
        <CustomSelect ariaLabel={t('sync.activeUser')} value={data.user.id} disabled={disabled} className="w-48" onChange={(id) => change(() => switchUser(id))}
          options={data.users.filter((u) => u.auth_kind === 'local' || u.id === data.user.id).map((u) => ({ value: u.id, label: sayName(u.display_name, zh), badge: u.auth_kind !== 'local' ? t(`sync.${u.auth_kind}`) : undefined }))} />
        <button type="button" className="weft-icon-btn" disabled={disabled} aria-label={t('sync.newUser')} title={t('sync.newUser')} onClick={() => setNaming('user')}><Plus size={16} /></button>
      </SetRow>
      <SetRow name={t('sync.workspace')}>
        <CustomSelect ariaLabel={t('sync.workspace')} value={data.workspace.id} disabled={disabled} className="w-48" onChange={(id) => change(() => switchWorkspace(id))} options={data.workspaces.map((w) => ({ value: w.id, label: sayName(w.name, zh) }))} />
        <button type="button" className="weft-icon-btn" disabled={disabled} aria-label={t('sync.newWorkspace')} title={t('sync.newWorkspace')} onClick={() => setNaming('workspace')}><Plus size={16} /></button>
      </SetRow>
      {naming && <NameModal title={t(naming === 'user' ? 'sync.newUser' : 'sync.newWorkspace')} busy={action.isPending} onSave={create} onClose={() => setNaming(null)} />}
    </Part>
  )
}

/** What a sign-in service needs to know Weft. The secret that is kept is never shown. */
function ProviderForm({ config, readOnly, onClose }: { config: OAuthProviderDTO; readOnly: boolean; onClose: () => void }) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const action = useSyncAction()
  const [copied, setCopied] = useState(false)
  const kind = config.provider
  const back = `${window.location.origin}/api/v1/auth/oauth/${kind}/callback`
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = e.currentTarget
    action.mutate(async () => {
      const fields = new FormData(form)
      const value = (key: string) => String(fields.get(key) ?? '').trim()
      const secret = String(fields.get('client_secret') ?? '')
      await saveProvider(kind, {
        client_id: value('client_id'), redirect_uri: value('redirect_uri'), enabled: fields.has('enabled'),
        ...(kind === 'oidc' && { issuer_url: value('issuer_url') }), ...(secret && { client_secret: secret }),
      })
      ;(form.elements.namedItem('client_secret') as HTMLInputElement).value = ''
      await qc.invalidateQueries({ queryKey: providersQuery.queryKey })
      return t('common.saved')
    })
  }
  const copy = () => void host.copyText(config.redirect_uri || back).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1400) })
  return (
    <Modal open onClose={onClose} title={t(`sync.${kind}`)} subtitle={kind === 'oidc' ? t('sync.oidcHelp') : undefined} widthClass="max-w-md">
      <form onSubmit={save} data-testid={`oauth-form-${kind}`} className="grid gap-4">
        {kind === 'oidc' && <Field label={t('sync.issuer')} name="issuer_url" type="url" mono defaultValue={config.issuer_url} />}
        <Field label={t('sync.clientId')} name="client_id" mono defaultValue={config.client_id} />
        <Field label={t('sync.secret')} name="client_secret" type="password" mono autoComplete="new-password" placeholder={config.has_secret ? t('sync.secretSaved') : undefined} />
        <Field label={t('sync.redirect')} name="redirect_uri" type="url" mono defaultValue={config.redirect_uri} placeholder={back} trailing={
          <button type="button" className="weft-icon-btn -mr-1.5" data-size="sm" aria-label={t('common.copy')} onClick={copy}>{copied ? <Check size={14} className="text-[var(--ok)]" /> : <Copy size={14} />}</button>
        } />
        <div className="flex items-center justify-between gap-3">
          <Switch name="enabled" defaultChecked={config.enabled} disabled={readOnly || action.isPending} label={t('sync.enable')} />
          <Button type="submit" variant="primary" disabled={readOnly || action.isPending}>{t('common.save')}</Button>
        </div>
      </form>
    </Modal>
  )
}

function ProviderLine({ config, readOnly }: { config: OAuthProviderDTO; readOnly: boolean }) {
  const { t } = useI18n()
  const action = useSyncAction()
  const [editing, setEditing] = useState(false)
  const [url, setUrl] = useState('')
  const kind = config.provider
  const name = t(`sync.${kind}`)
  const Sign = SIGNS[kind]
  const login = () => {
    setUrl('')
    action.mutate(async () => {
      const result = await startOAuth(kind)
      if (!httpUrl(result.authorize_url) || result.code_challenge_method !== 'S256') throw new Error(t('sync.invalidLogin'))
      setUrl(result.authorize_url)
    })
  }
  return (
    <section aria-label={name} data-testid={`oauth-provider-row-${kind}`} className="weft-line" data-tall="" data-still="">
      <span className="weft-line-sign"><Sign size={17} strokeWidth={1.8} /></span>
      <div className="weft-line-words">
        <b>{name}</b>
        {url ? <small><a href={url} rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-[var(--signal)]">{t('sync.continueLogin', { provider: name })}<ArrowUpRight size={12} /></a></small>
          : <small>{t(config.enabled ? 'sync.enabled' : 'sync.disabled')}</small>}
      </div>
      <button type="button" className="weft-tool" data-testid={`oauth-configure-${kind}`} aria-haspopup="dialog" onClick={() => setEditing(true)}>{t('sync.configure')}</button>
      <Button size="sm" disabled={!config.enabled || action.isPending || readOnly} onClick={login}>{t('sync.login')}</Button>
      {editing && <ProviderForm config={config} readOnly={readOnly} onClose={() => setEditing(false)} />}
    </section>
  )
}

/** Who somebody is, and the services they can sign in with. */
export function AccountOAuthPanel({ readOnly }: { readOnly: boolean }) {
  const { locale, t } = useI18n()
  const me = useQuery(identityQuery)
  const configs = useQuery(providersQuery)
  return (
    <>
      {me.data?.user ? <Identity key={me.data.user.id} data={me.data} readOnly={readOnly} /> : <QueryMessage error={me.error} />}
      <Part name={t('sync.providers')} testId="sync-oauth-provider-list" note={locale === 'zh-CN' ? '先在那边登记 Weft，再把给你的 ID 和密钥填进来。' : 'Register Weft there first, then fill in the ID and the secret you get.'}>
        {configs.data?.providers ? KINDS.map((kind) => {
          const config = configs.data.providers.find((p) => p.provider === kind)
          return config && <ProviderLine key={kind} config={config} readOnly={readOnly} />
        }) : <QueryMessage error={configs.error} />}
      </Part>
    </>
  )
}
