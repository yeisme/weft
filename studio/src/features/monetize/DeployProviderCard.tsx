import { useEffect, useState, type FormEvent } from 'react'
import { Check, Cloud, Copy, ExternalLink, KeyRound, Terminal, Triangle, Unplug } from 'lucide-react'
import {
  connectDeployProvider,
  disconnectDeployProvider,
  startDeployCliLogin,
  type CliLoginResponse,
  type DeployProviderId,
  type DeployProviderStatusDTO,
} from '../../api/endpoints/deploy'
import { subscribeDeploySSE } from '../../api/sse'
import { SetRow } from '../../components/page/Part'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Input } from '../../components/ui/Input'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import '../share/delivery.css'

const DEFAULT_TOKEN_URLS: Record<DeployProviderId, string> = {
  vercel: 'https://vercel.com/account/tokens',
  cloudflare: 'https://dash.cloudflare.com/profile/api-tokens',
}

const DEFAULT_CLI_HINTS: Record<DeployProviderId, string> = {
  vercel: 'npm i -g vercel && vercel login',
  cloudflare: 'npm i -g wrangler && wrangler login',
}

export interface DeployProviderCardProps {
  status: DeployProviderStatusDTO
  selectedAccountId: string
  readOnly: boolean
  onSelectAccount: (accountId: string) => void
  onChanged: () => void
}

/** One place a website can be published to: whether it is connected, and how to connect it. */
export function DeployProviderCard({ status, selectedAccountId, readOnly, onSelectAccount, onChanged }: DeployProviderCardProps) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const pushToast = useUIStore((s) => s.pushToast)

  const [tokenOpen, setTokenOpen] = useState(false)
  const [tokenValue, setTokenValue] = useState('')
  const [verifying, setVerifying] = useState(false)
  const [cliLoading, setCliLoading] = useState(false)
  const [cliResult, setCliResult] = useState<CliLoginResponse | null>(null)
  const [disconnecting, setDisconnecting] = useState(false)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const providerLabel = status.provider === 'vercel' ? t('deploy.providerVercel') : t('deploy.providerCloudflare')
  const tokenUrl = status.token_create_url || DEFAULT_TOKEN_URLS[status.provider]

  useEffect(() => {
    return subscribeDeploySSE((evt) => {
      if (evt.provider !== status.provider) return
      if (evt.login_url || evt.user_code) {
        setCliResult((prev) => ({
          ...prev,
          started: true,
          cli_installed: true,
          login_url: evt.login_url || prev?.login_url,
          user_code: evt.user_code || prev?.user_code,
          message: evt.message || prev?.message,
        }))
      }
      if (evt.status === 'connected' || evt.status === 'ready') onChanged()
    })
  }, [onChanged, status.provider])

  const authSource = status.auth_source === 'token' ? t('deploy.authSourceToken') : status.auth_source === 'cli' ? t('deploy.authSourceCli') : status.auth_source === 'env' ? t('deploy.authSourceEnv') : ''

  const handleBrowserLogin = async () => {
    if (readOnly) return
    setCliLoading(true)
    try {
      const res = await startDeployCliLogin(status.provider)
      setCliResult(res)
      if (res.status === 'connected') onChanged()
    } catch {
      pushToast({ tone: 'error', title: t('deploy.actionError') })
    } finally {
      setCliLoading(false)
    }
  }

  const handleConnectToken = async (e: FormEvent) => {
    e.preventDefault()
    if (!tokenValue.trim() || readOnly) return
    setVerifying(true)
    try {
      await connectDeployProvider(status.provider, { token: tokenValue.trim(), account_id: selectedAccountId || undefined })
      setTokenValue('')
      setTokenOpen(false)
      setCliResult(null)
      onChanged()
      pushToast({ tone: 'success', title: t('deploy.connectedToast', { provider: providerLabel }) })
    } catch {
      pushToast({ tone: 'error', title: t('deploy.actionError') })
    } finally {
      setVerifying(false)
    }
  }

  const handleDisconnect = async () => {
    if (readOnly) return
    setDisconnecting(true)
    try {
      await disconnectDeployProvider(status.provider)
      setCliResult(null)
      onChanged()
      pushToast({ tone: 'info', title: t('deploy.disconnectedToast', { provider: providerLabel }) })
    } catch {
      pushToast({ tone: 'error', title: t('deploy.actionError') })
    } finally {
      setDisconnecting(false)
    }
  }

  const handleCopy = async (key: string, text: string) => {
    try {
      await host.copyText(text)
      setCopiedKey(key)
      setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1500)
    } catch {
      pushToast({ tone: 'error', title: t('deploy.actionError') })
    }
  }

  const accountOptions = (status.accounts ?? []).map((acc) => ({ value: acc.id, label: acc.name }))
  const state = status.connected ? t('deploy.statusConnected') : status.cli_installed ? t('deploy.statusCliDetected') : t('deploy.statusDisconnected')
  const facts = [
    status.cli_installed ? t('deploy.cliVersion', { version: status.cli_version || 'ok' }) : t('deploy.cliNotInstalled'),
    status.account_label,
    status.connected ? authSource : '',
  ].filter(Boolean).join(' · ')
  const commandHint = cliResult?.command_hint || DEFAULT_CLI_HINTS[status.provider]

  return (
    <div className="weft-provider" data-testid={`deploy-provider-card-${status.provider}`}>
      <div className="weft-line" data-tall="">
        <span className="weft-line-sign">{status.provider === 'vercel' ? <Triangle size={13} className="fill-current" /> : <Cloud size={16} />}</span>
        <div className="weft-line-words">
          <b>{providerLabel}<em data-tone={status.connected ? 'ok' : undefined}>{state}</em></b>
          <small>{facts}</small>
        </div>
        {!readOnly && (
          <div className="weft-line-acts" data-on={!status.connected || cliLoading || tokenOpen || undefined}>
            <Button size="xs" loading={cliLoading} data-testid={`deploy-cli-login-${status.provider}`} onClick={() => void handleBrowserLogin()}>{t('deploy.browserLogin')}</Button>
            <button type="button" className="weft-tool" aria-expanded={tokenOpen} data-testid={`deploy-token-toggle-${status.provider}`} onClick={() => setTokenOpen((v) => !v)}><KeyRound size={14} /><span>{zh ? '粘贴 Token' : 'Paste a token'}</span></button>
            {status.connected && (
              <button type="button" className="weft-icon-btn" disabled={disconnecting} aria-label={`${t('deploy.disconnect')} ${providerLabel}`} title={t('deploy.disconnect')} data-testid={`deploy-disconnect-${status.provider}`} onClick={() => void handleDisconnect()}><Unplug size={15} strokeWidth={1.8} /></button>
            )}
          </div>
        )}
      </div>

      {accountOptions.length > 0 && (
        <SetRow name={t('deploy.accountSelectLabel')}>
          <CustomSelect value={selectedAccountId || status.selected_account_id || accountOptions[0]?.value || ''} onChange={onSelectAccount} options={accountOptions} className="w-56"
            ariaLabel={t('deploy.accountSelectLabel')} dataTestId={`deploy-account-select-${status.provider}`} />
        </SetRow>
      )}

      {cliResult && (
        <div className="weft-provider-more" data-testid={`deploy-cli-panel-${status.provider}`}>
          <p className="font-medium text-[var(--ink)]">{t('deploy.cliLoginTitle')}</p>
          {cliResult.login_url ? (
            <div className="flex flex-wrap items-center gap-2">
              <a href={cliResult.login_url} target="_blank" rel="noopener noreferrer" className="weft-tool -ml-3" data-testid={`deploy-cli-url-${status.provider}`}><ExternalLink size={14} /><span>{t('deploy.cliLoginOpenUrl')}</span></a>
              {cliResult.user_code && (
                <button type="button" className="weft-tool" onClick={() => void handleCopy('code', cliResult.user_code!)}>
                  <span>{t('deploy.cliLoginCode')} <code className="font-mono">{cliResult.user_code}</code></span>
                  {copiedKey === 'code' ? <Check size={14} className="text-[var(--ok)]" /> : <Copy size={14} />}
                </button>
              )}
            </div>
          ) : (
            <>
              <p className="text-pretty text-[var(--ink-2)]">{cliResult.message || t('deploy.cliInstallHint')}</p>
              <div className="flex items-center gap-2">
                <Terminal size={14} className="flex-none text-[var(--ink-3)]" aria-hidden="true" />
                <code className="min-w-0 truncate font-mono text-[12px] text-[var(--ink)]">{commandHint}</code>
                <button type="button" className="weft-icon-btn" aria-label={copiedKey === 'cmd' ? t('common.copied') : t('common.copy')} onClick={() => void handleCopy('cmd', commandHint)}>
                  {copiedKey === 'cmd' ? <Check size={14} className="text-[var(--ok)]" /> : <Copy size={14} />}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {tokenOpen && !readOnly && (
        <form className="weft-provider-more" data-testid={`deploy-token-form-${status.provider}`} onSubmit={(e) => void handleConnectToken(e)}>
          <div className="flex items-center gap-2">
            <Input mono autoFocus type="password" autoComplete="off" data-testid={`deploy-token-input-${status.provider}`} value={tokenValue} onChange={(e) => setTokenValue(e.target.value)}
              placeholder={t('deploy.tokenInputPlaceholder')} aria-label={t('deploy.tokenInputPlaceholder')} />
            <Button type="submit" loading={verifying} disabled={!tokenValue.trim()} data-testid={`deploy-token-submit-${status.provider}`}>{verifying ? t('deploy.verifying') : t('deploy.verifyAndConnect')}</Button>
          </div>
          <a href={tokenUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[12px] text-[var(--signal)]">{t('deploy.getTokenLink', { provider: providerLabel })}<ExternalLink size={12} /></a>
        </form>
      )}
    </div>
  )
}
