import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowUpRight,
  Check,
  Chrome,
  CircleUserRound,
  Cloud,
  Copy,
  Github,
  Languages,
  Settings2,
} from 'lucide-react'
import {
  createUser,
  createWorkspace,
  identityQuery,
  logoutAuthSession,
  providersQuery,
  saveProvider,
  startOAuth,
  switchUser,
  switchWorkspace,
  type IdentityDTO,
  type OAuthKind,
  type OAuthProviderDTO,
} from '../../api/endpoints/auth'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Disclosure } from '../../components/ui/Disclosure'
import { Field as UiField } from '../../components/ui/Input'
import { Switch } from '../../components/ui/Switch'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { Card, cardClass, Field, httpUrl, metaClass, QueryMessage, useSyncAction } from './syncControls'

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
  const disabled = readOnly || action.isPending
  const statusLabel = signedIn
    ? t('sync.signedIn', { provider: t(`sync.${data.user.auth_kind}`) })
    : t('sync.localProfile')

  return (
    <Card
      title={t('sync.profile')}
      action={
        <div className="flex items-center gap-2">
          <Button size="sm" variant="secondary" onClick={() => openAuthModal('login')}>
            {t('sync.openAuthModal')}
          </Button>
          {signedIn && (
            <Button
              size="sm"
              variant="ghost"
              disabled={action.isPending}
              onClick={() => changeIdentity(logoutAuthSession)}
            >
              {t('sync.logout')}
            </Button>
          )}
        </div>
      }
    >
      <div className="flex items-center gap-3 rounded-[var(--radius-control,10px)] bg-[var(--bg-well)]/70 px-3.5 py-2.5">
        {data.user.avatar_url ? (
          <img
            src={data.user.avatar_url}
            alt=""
            referrerPolicy="no-referrer"
            className="size-10 shrink-0 rounded-full border border-[var(--line)] object-cover"
          />
        ) : (
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-2)] shadow-[var(--shadow-card)]">
            <CircleUserRound size={22} strokeWidth={1.5} />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-sm font-semibold text-[var(--ink)]">
              {data.user.display_name || t('sync.localCreator')}
            </h3>
            <Badge tone={signedIn ? 'ok' : 'neutral'} dot>
              {statusLabel}
            </Badge>
          </div>
          <p className="mt-0.5 truncate text-[11px] text-[var(--ink-3)]">
            {data.workspace.name}
          </p>
        </div>
      </div>

      <div className="grid gap-5 border-t border-[var(--line)] pt-4 sm:grid-cols-2">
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
            <Button
              type="submit"
              size="md"
              variant={newName.trim() ? 'primary' : 'secondary'}
              disabled={disabled || !newName.trim()}
            >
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
            <Button
              type="submit"
              size="md"
              variant={workspaceName.trim() ? 'primary' : 'secondary'}
              disabled={disabled || !workspaceName.trim()}
            >
              {t('common.create')}
            </Button>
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
  const [copiedRedirect, setCopiedRedirect] = useState(false)
  const kind = config.provider
  const name = t(`sync.${kind}`)
  const Icon = providerIcons[kind]
  const defaultRedirect = `${typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:18990'}/api/v1/auth/oauth/${kind}/callback`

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
    <section aria-label={name} className={cardClass}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-control-sm,8px)] border border-[var(--line)] bg-[var(--bg-well)] text-[var(--ink)]">
            <Icon size={15} strokeWidth={1.75} />
          </span>
          <h3 className="truncate text-sm font-semibold text-[var(--ink)]">{name}</h3>
        </div>
        <Badge tone={config.enabled ? 'ok' : 'neutral'} dot>
          {t(config.enabled ? 'sync.enabled' : 'sync.disabled')}
        </Badge>
      </div>
      {kind === 'oidc' && <p className={metaClass}>{t('sync.oidcHelp')}</p>}

      <Disclosure
        variant="ghost"
        icon={<Settings2 size={13} />}
        label={t('sync.configure')}
      >
        <form
          onSubmit={submit}
          className="grid gap-3 rounded-[var(--radius-control,10px)] border border-[var(--line)] bg-[var(--bg-canvas)] p-3"
        >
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
            <Field
              label={t('sync.issuer')}
              name="issuer_url"
              type="url"
              mono
              defaultValue={config.issuer_url}
            />
          )}
          <Field
            label={t('sync.redirect')}
            name="redirect_uri"
            type="url"
            mono
            defaultValue={config.redirect_uri}
            placeholder={defaultRedirect}
            trailing={
              <button
                type="button"
                aria-label={t('common.copy')}
                onClick={copyRedirect}
                className="flex h-5 w-5 items-center justify-center rounded-[var(--radius-micro,4px)] text-[var(--ink-3)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
              >
                {copiedRedirect ? (
                  <Check className="h-3 w-3 text-[var(--ok)]" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
              </button>
            }
          />
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-2.5">
            <Switch
              name="enabled"
              defaultChecked={config.enabled}
              disabled={readOnly || action.isPending}
              label={t('sync.enable')}
            />
            <Button
              type="submit"
              size="md"
              variant="primary"
              disabled={readOnly || action.isPending}
            >
              {t('common.save')}
            </Button>
          </div>
        </form>
      </Disclosure>

      <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
        <Button
          size="md"
          variant="secondary"
          disabled={!config.enabled || action.isPending || readOnly}
          onClick={login}
        >
          {t('sync.login')}
        </Button>
        {loginUrl && (
          <a
            href={loginUrl}
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs font-medium text-[var(--signal)] underline underline-offset-2"
          >
            {t('sync.continueLogin', { provider: name })}
            <ArrowUpRight size={12} />
          </a>
        )}
      </div>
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
      <div className="flex items-center justify-between pt-1">
        <h2 className="text-sm font-semibold tracking-tight text-[var(--ink)]">
          {t('sync.providers')}
        </h2>
      </div>
      {configs.data?.providers ? (
        <div className="grid items-start gap-3.5 sm:grid-cols-2">
          {providers.map((kind) => {
            const config = configs.data.providers.find((p) => p.provider === kind)
            return config && <ProviderCard key={kind} config={config} readOnly={readOnly} />
          })}
        </div>
      ) : (
        <QueryMessage error={configs.error} />
      )}
    </>
  )
}
