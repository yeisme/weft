import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUpRight, CircleUserRound, Settings2 } from 'lucide-react'
import {
  createUser, createWorkspace, identityQuery, logoutAuthSession, providersQuery, saveProvider, startOAuth,
  switchUser, switchWorkspace, type IdentityDTO, type OAuthKind, type OAuthProviderDTO,
} from '../../api/endpoints/auth'
import { handleProGateError, licenseQuery } from '../../api/endpoints/license'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'
import { Card, cardClass, Field, httpUrl, metaClass, QueryMessage, useSyncAction } from './syncControls'
import { useUIStore } from '../../state/ui'

const providers: OAuthKind[] = ['github', 'google', 'feishu', 'oidc']

function IdentityCard({ data, readOnly }: { data: IdentityDTO; readOnly: boolean }) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const action = useSyncAction()
  const license = useQuery(licenseQuery)
  const openAuthModal = useUIStore((s) => s.openAuthModal)
  const [newName, setNewName] = useState('')
  const [workspaceName, setWorkspaceName] = useState('')
  const signedIn = data.user.auth_kind !== 'local'
  const changeIdentity = (change: () => Promise<unknown>) => action.mutate(async () => {
    await change()
    await qc.resetQueries()
  })

  const create = (e: FormEvent, kind: 'user' | 'workspace') => {
    e.preventDefault()
    action.mutate(async () => {
      if (kind === 'user') {
        await createUser(newName.trim())
        setNewName('')
      } else {
        try {
          await createWorkspace(workspaceName.trim())
        } catch (err) {
          if (handleProGateError(err, openAuthModal, 'max_workspaces')) return
          throw err
        }
        setWorkspaceName('')
      }
      await qc.invalidateQueries({ queryKey: identityQuery.queryKey })
      return t('common.saved')
    })
  }
  const disabled = readOnly || action.isPending
  return (
    <Card title={t('sync.profile')}>
      <div className="flex items-center gap-3">
        {data.user.avatar_url
          ? <img src={data.user.avatar_url} alt="" referrerPolicy="no-referrer" className="size-9 rounded-full object-cover" />
          : <CircleUserRound size={32} strokeWidth={1.3} />}
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold">{data.user.display_name || t('sync.localCreator')}</h3>
          <p className={metaClass}>{signedIn ? t('sync.signedIn', { provider: t(`sync.${data.user.auth_kind}`) }) : t('sync.localProfile')}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={() => openAuthModal('login')}>{t('sync.openAuthModal')}</Button>
          {signedIn && <Button disabled={action.isPending} onClick={() => changeIdentity(logoutAuthSession)}>{t('sync.logout')}</Button>}
        </div>
      </div>
      <div className="grid gap-4 border-t border-[var(--line)] pt-3 sm:grid-cols-2">
        <div className="grid gap-2">
          <span className={metaClass}>{t('sync.activeUser')}</span>
          <CustomSelect ariaLabel={t('sync.activeUser')} value={data.user.id} disabled={disabled}
            options={data.users.filter(u => u.auth_kind === 'local' || u.id === data.user.id).map(u => ({ value: u.id, label: u.display_name }))}
            onChange={id => changeIdentity(() => switchUser(id))} />
          <form onSubmit={e => create(e, 'user')} className="flex items-end gap-2">
            <Field label={t('sync.newUser')} value={newName} onChange={e => setNewName(e.target.value)} required />
            <Button type="submit" disabled={disabled || !newName.trim()}>{t('common.create')}</Button>
          </form>
        </div>
        <div className="grid gap-2">
          <span className="flex items-center gap-2">
            <span className={metaClass}>{t('sync.workspace')}</span>
            {license.data?.limits && !license.data.pro_active && <span className="rounded-full bg-[var(--bg-well)] px-2 py-0.5 text-[10px] text-[var(--ink-2)]">{t('sync.workspaceQuota', { count: data.workspaces.length, limit: license.data.limits.max_workspaces || 1 })}</span>}
          </span>
          <CustomSelect ariaLabel={t('sync.workspace')} value={data.workspace.id} disabled={disabled}
            options={data.workspaces.map(w => ({ value: w.id, label: w.name }))}
            onChange={id => changeIdentity(() => switchWorkspace(id))} />
          <form onSubmit={e => create(e, 'workspace')} className="flex items-end gap-2">
            <Field label={t('sync.newWorkspace')} value={workspaceName} onChange={e => setWorkspaceName(e.target.value)} required />
            <Button type="submit" disabled={disabled || !workspaceName.trim()}>{t('common.create')}</Button>
          </form>
        </div>
      </div>
    </Card>
  )
}

function ProviderCard({ config, readOnly }: { config: OAuthProviderDTO; readOnly: boolean }) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const action = useSyncAction()
  const [loginUrl, setLoginUrl] = useState('')
  const kind = config.provider
  const name = t(`sync.${kind}`)
  const submit = (e: FormEvent<HTMLFormElement>) => {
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
      const secretField = form.elements.namedItem('client_secret') as HTMLInputElement
      secretField.value = ''
      setLoginUrl('')
      await qc.invalidateQueries({ queryKey: providersQuery.queryKey })
      return t('common.saved')
    })
  }
  const login = () => {
    setLoginUrl('')
    action.mutate(async () => {
      const result = await startOAuth(kind)
      if (!httpUrl(result.authorize_url) || result.code_challenge_method !== 'S256') throw new Error(t('sync.invalidLogin'))
      setLoginUrl(result.authorize_url)
    })
  }

  return (
    <section aria-label={name} className={cardClass}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{name}</h3>
        <span className={metaClass}>{t(config.enabled ? 'sync.enabled' : 'sync.disabled')}</span>
      </div>
      {kind === 'oidc' && <p className={metaClass}>{t('sync.oidcHelp')}</p>}
      <details>
        <summary className="w-fit cursor-pointer text-xs text-[var(--ink-2)]"><Settings2 size={13} className="mr-1 inline" />{t('sync.configure')}</summary>
        <form onSubmit={submit} className="mt-3 grid gap-3">
          <Field label={t('sync.clientId')} name="client_id" defaultValue={config.client_id} />
          <Field label={t('sync.secret')} name="client_secret" type="password" autoComplete="new-password"
            placeholder={config.has_secret ? t('sync.secretSaved') : undefined} />
          {kind === 'oidc' && <Field label={t('sync.issuer')} name="issuer_url" type="url" defaultValue={config.issuer_url} />}
          <Field label={t('sync.redirect')} name="redirect_uri" type="url" defaultValue={config.redirect_uri}
            placeholder={`${typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:18990'}/api/v1/auth/oauth/${kind}/callback`} />
          <div className="flex items-center justify-between">
            <label className="flex items-center gap-2 text-xs"><input type="checkbox" name="enabled" defaultChecked={config.enabled} />{t('sync.enable')}</label>
            <Button type="submit" disabled={readOnly || action.isPending}>{t('common.save')}</Button>
          </div>
        </form>
      </details>
      <Button disabled={!config.enabled || action.isPending || readOnly} onClick={login}>{t('sync.login')}</Button>
      {loginUrl && <a href={loginUrl} rel="noreferrer" className="flex items-center gap-1 text-xs text-[var(--signal)] underline">
        {t('sync.continueLogin', { provider: name })}<ArrowUpRight size={12} />
      </a>}
    </section>
  )
}

export function AccountOAuthPanel({ readOnly }: { readOnly: boolean }) {
  const { t } = useI18n()
  const me = useQuery(identityQuery)
  const configs = useQuery(providersQuery)
  return <>
    {me.data?.user ? <IdentityCard key={me.data.user.id} data={me.data} readOnly={readOnly} /> : <QueryMessage error={me.error} />}
    <h2 className="text-sm font-semibold">{t('sync.providers')}</h2>
    {configs.data?.providers ? <div className="grid items-start gap-3 sm:grid-cols-2">
      {providers.map(kind => {
        const config = configs.data.providers.find(p => p.provider === kind)
        return config && <ProviderCard key={kind} config={config} readOnly={readOnly} />
      })}
    </div> : <QueryMessage error={configs.error} />}
  </>
}
