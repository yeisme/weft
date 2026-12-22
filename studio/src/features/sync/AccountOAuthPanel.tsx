import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUpRight, Check, ChevronRight, Chrome, CircleUserRound, Cloud, Copy, Github, Languages } from 'lucide-react'
import {
  createUser, createWorkspace, identityQuery, logoutAuthSession, providersQuery,
  saveProvider, startOAuth, switchUser, switchWorkspace,
  type IdentityDTO, type OAuthKind, type OAuthProviderDTO,
} from '../../api/endpoints/auth'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Field as UiField } from '../../components/ui/Input'
import { Switch } from '../../components/ui/Switch'
import { Tooltip } from '../../components/ui/Tooltip'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { Card, Field, httpUrl, QueryMessage, StatusDot, useSyncAction } from './syncControls'

const providers: OAuthKind[] = ['github', 'google', 'feishu', 'oidc']
const providerIcons: Record<OAuthKind, typeof Github> = {
  github: Github,
  google: Chrome,
  feishu: Languages,
  oidc: Cloud,
}

function IdentityCard({ data, readOnly }: { data: IdentityDTO; readOnly: boolean }) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const action = useSyncAction()
  const openAuthModal = useUIStore((s) => s.openAuthModal)
  const [newName, setNewName] = useState('')
  const [workspaceName, setWorkspaceName] = useState('')
  const signedIn = data.user.auth_kind !== 'local'
  const disabled = readOnly || action.isPending
  const statusLabel = signedIn
    ? t('sync.signedIn', { provider: t(`sync.${data.user.auth_kind}`) })
    : t('sync.localProfile')

  const changeIdentity = (change: () => Promise<unknown>) =>
    action.mutate(async () => {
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
        await createWorkspace(workspaceName.trim())
        setWorkspaceName('')
      }
      await qc.invalidateQueries({ queryKey: identityQuery.queryKey })
      return t('common.saved')
    })
  }

  return (
    <Card
      title={t('sync.profile')}
      action={
        <div className="flex items-center gap-2">
          <Button size="sm" variant="secondary" onClick={() => openAuthModal('login')}>
            {t('sync.openAuthModal')}
          </Button>
          {signedIn && (
            <Button size="sm" variant="ghost" disabled={action.isPending} onClick={() => changeIdentity(logoutAuthSession)}>
              {t('sync.logout')}
            </Button>
          )}
        </div>
      }
    >
      <div data-testid="sync-identity-summary" className="flex items-center gap-3.5 border-b border-[var(--line)] pb-4">
        {data.user.avatar_url ? (
          <img
            src={data.user.avatar_url}
            alt=""
            referrerPolicy="no-referrer"
            className="size-10 shrink-0 rounded-full object-cover"
          />
        ) : (
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[var(--bg-well)] text-[var(--ink-2)]">
            <CircleUserRound size={22} strokeWidth={1.5} />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
            <h3 className="truncate text-sm font-semibold tracking-tight text-[var(--ink)]">
              {data.user.display_name || t('sync.localCreator')}
            </h3>
            <StatusDot tone={signedIn ? 'ok' : 'neutral'} label={statusLabel} />
          </div>
          <p className="mt-0.5 truncate text-xs text-[var(--ink-2)]">{data.workspace.name}</p>
        </div>
      </div>

      <div className="grid gap-5 pt-0.5 sm:grid-cols-2">
        <div className="grid gap-3">
          <UiField label={t('sync.activeUser')} as="div">
            <CustomSelect
              ariaLabel={t('sync.activeUser')}
              value={data.user.id}
              disabled={disabled}
              className="w-full"
              options={data.users
                .filter((u) => u.auth_kind === 'local' || u.id === data.user.id)
                .map((u) => ({
                  value: u.id,
                  label: u.display_name,
                  badge: u.auth_kind !== 'local' ? t(`sync.${u.auth_kind}`) : undefined,
                }))}
              onChange={(id) => changeIdentity(() => switchUser(id))}
            />
          </UiField>
          <form onSubmit={(e) => create(e, 'user')} className="flex items-end gap-2">
            <Field
              label={t('sync.newUser')}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={t('sync.newUser')}
              required
            />
            <Button type="submit" size="md" variant={newName.trim() ? 'primary' : 'secondary'} disabled={disabled || !newName.trim()}>
              {t('common.create')}
            </Button>
          </form>
        </div>

        <div className="grid gap-3">
          <UiField label={t('sync.workspace')} as="div">
            <CustomSelect
              ariaLabel={t('sync.workspace')}
              value={data.workspace.id}
              disabled={disabled}
              className="w-full"
              options={data.workspaces.map((w) => ({ value: w.id, label: w.name }))}
              onChange={(id) => changeIdentity(() => switchWorkspace(id))}
            />
          </UiField>
          <form onSubmit={(e) => create(e, 'workspace')} className="flex items-end gap-2">
            <Field
              label={t('sync.newWorkspace')}
              value={workspaceName}
              onChange={(e) => setWorkspaceName(e.target.value)}
              placeholder={t('sync.newWorkspace')}
              required
            />
            <Button type="submit" size="md" variant={workspaceName.trim() ? 'primary' : 'secondary'} disabled={disabled || !workspaceName.trim()}>
              {t('common.create')}
            </Button>
          </form>
        </div>
      </div>
    </Card>
  )
}

function ProviderRow({ config, readOnly }: { config: OAuthProviderDTO; readOnly: boolean }) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const action = useSyncAction()
  const [expanded, setExpanded] = useState(false)
  const [loginUrl, setLoginUrl] = useState('')
  const [copiedRedirect, setCopiedRedirect] = useState(false)
  const kind = config.provider
  const name = t(`sync.${kind}`)
  const Icon = providerIcons[kind]
  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:18990'
  const defaultRedirect = `${origin}/api/v1/auth/oauth/${kind}/callback`

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = e.currentTarget
    action.mutate(async () => {
      const fields = new FormData(form)
      const value = (key: string) => String(fields.get(key) ?? '').trim()
      const secret = String(fields.get('client_secret') ?? '')
      await saveProvider(kind, {
        client_id: value('client_id'),
        redirect_uri: value('redirect_uri'),
        enabled: fields.has('enabled'),
        ...(kind === 'oidc' && { issuer_url: value('issuer_url') }),
        ...(secret && { client_secret: secret }),
      })
      ;(form.elements.namedItem('client_secret') as HTMLInputElement).value = ''
      setLoginUrl('')
      await qc.invalidateQueries({ queryKey: providersQuery.queryKey })
      return t('common.saved')
    })
  }

  const login = () => {
    setLoginUrl('')
    action.mutate(async () => {
      const result = await startOAuth(kind)
      if (!httpUrl(result.authorize_url) || result.code_challenge_method !== 'S256') {
        throw new Error(t('sync.invalidLogin'))
      }
      setLoginUrl(result.authorize_url)
    })
  }

  const copyRedirect = () => {
    void host.copyText(config.redirect_uri || defaultRedirect).then(() => {
      setCopiedRedirect(true)
      window.setTimeout(() => setCopiedRedirect(false), 1400)
    })
  }

  return (
    <section aria-label={name} data-testid={`oauth-provider-row-${kind}`}>
      <div className="flex min-h-[56px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-control-sm,8px)] bg-[var(--bg-well)] text-[var(--ink)]">
            <Icon size={15} strokeWidth={1.75} />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
              <h3 className="truncate text-[13px] font-semibold text-[var(--ink)]">{name}</h3>
              <StatusDot tone={config.enabled ? 'ok' : 'neutral'} label={t(config.enabled ? 'sync.enabled' : 'sync.disabled')} />
            </div>
            {kind === 'oidc' && (
              <p className="mt-0.5 truncate text-[11px] text-[var(--ink-3)]">{t('sync.oidcHelp')}</p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            variant="ghost"
            aria-expanded={expanded}
            data-testid={`oauth-configure-${kind}`}
            onClick={() => setExpanded((open) => !open)}
          >
            <ChevronRight
              size={13}
              className={`text-[var(--ink-3)] transition-transform duration-[var(--dur-micro)] ease-[var(--ease-spring)] motion-reduce:transition-none ${expanded ? 'rotate-90 text-[var(--ink)]' : ''}`}
            />
            <span>{t('sync.configure')}</span>
          </Button>
          <Button size="sm" variant="secondary" disabled={!config.enabled || action.isPending || readOnly} onClick={login}>
            {t('sync.login')}
          </Button>
        </div>
      </div>

      {loginUrl && (
        <div className="flex items-center justify-between gap-2 border-t border-[var(--line)] px-4 py-2 sm:px-5">
          <a
            href={loginUrl}
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs font-medium text-[var(--signal)] underline underline-offset-2"
          >
            {t('sync.continueLogin', { provider: name })}
            <ArrowUpRight size={12} />
          </a>
        </div>
      )}

      {expanded && (
        <form
          onSubmit={submit}
          data-testid={`oauth-form-${kind}`}
          className="border-t border-[var(--line)] bg-[var(--bg-canvas)]/45 px-4 py-3.5 sm:px-5"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('sync.clientId')} name="client_id" mono defaultValue={config.client_id} />
            <Field
              label={t('sync.secret')}
              name="client_secret"
              type="password"
              mono
              autoComplete="new-password"
              placeholder={config.has_secret ? t('sync.secretSaved') : undefined}
            />
            {kind === 'oidc' && (
              <Field label={t('sync.issuer')} name="issuer_url" type="url" mono defaultValue={config.issuer_url} />
            )}
            <Field
              label={t('sync.redirect')}
              name="redirect_uri"
              type="url"
              mono
              wrapperClassName={kind === 'oidc' ? 'min-w-0' : 'min-w-0 sm:col-span-2'}
              defaultValue={config.redirect_uri}
              placeholder={defaultRedirect}
              trailing={
                <Tooltip label={copiedRedirect ? t('common.copied') : t('common.copy')}>
                  <button
                    type="button"
                    aria-label={t('common.copy')}
                    onClick={copyRedirect}
                    className="flex h-5 w-5 items-center justify-center rounded-[var(--radius-micro,4px)] text-[var(--ink-3)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
                  >
                    {copiedRedirect ? <Check className="h-3 w-3 text-[var(--ok)]" /> : <Copy className="h-3 w-3" />}
                  </button>
                </Tooltip>
              }
            />
          </div>
          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
            <Switch name="enabled" defaultChecked={config.enabled} disabled={readOnly || action.isPending} label={t('sync.enable')} />
            <Button type="submit" size="sm" variant="primary" disabled={readOnly || action.isPending}>
              {t('common.save')}
            </Button>
          </div>
        </form>
      )}
    </section>
  )
}

export function AccountOAuthPanel({ readOnly }: { readOnly: boolean }) {
  const { t } = useI18n()
  const me = useQuery(identityQuery)
  const configs = useQuery(providersQuery)
  return (
    <>
      {me.data?.user ? (
        <IdentityCard key={me.data.user.id} data={me.data} readOnly={readOnly} />
      ) : (
        <QueryMessage error={me.error} />
      )}

      <div className="space-y-2.5">
        <h2 className="text-xs font-semibold tracking-tight text-[var(--ink-2)]">{t('sync.providers')}</h2>
        {configs.data?.providers ? (
          <div
            data-testid="sync-oauth-provider-list"
            className="divide-y divide-[var(--line)] overflow-hidden rounded-[var(--radius-card,14px)] border border-[var(--line)] bg-[var(--bg-surface)] shadow-[var(--specular-top),var(--shadow-card)]"
          >
            {providers.map((kind) => {
              const config = configs.data.providers.find((p) => p.provider === kind)
              return config && <ProviderRow key={kind} config={config} readOnly={readOnly} />
            })}
          </div>
        ) : (
          <QueryMessage error={configs.error} />
        )}
      </div>
    </>
  )
}
