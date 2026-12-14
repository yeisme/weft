import { useEffect, useState } from 'react'
import {
  Check,
  Cloud,
  Copy,
  ExternalLink,
  Globe,
  KeyRound,
  Loader2,
  Terminal,
  Triangle,
  Unplug,
} from 'lucide-react'
import {
  connectDeployProvider,
  disconnectDeployProvider,
  startDeployCliLogin,
  type CliLoginResponse,
  type DeployProviderId,
  type DeployProviderStatusDTO,
} from '../../api/endpoints/deploy'
import { subscribeDeploySSE } from '../../api/sse'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'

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

export function DeployProviderCard({
  status,
  selectedAccountId,
  readOnly,
  onSelectAccount,
  onChanged,
}: DeployProviderCardProps) {
  const { t } = useI18n()
  const pushToast = useUIStore((s) => s.pushToast)

  const [tokenOpen, setTokenOpen] = useState(false)
  const [tokenValue, setTokenValue] = useState('')
  const [verifying, setVerifying] = useState(false)
  const [cliLoading, setCliLoading] = useState(false)
  const [cliResult, setCliResult] = useState<CliLoginResponse | null>(null)
  const [disconnecting, setDisconnecting] = useState(false)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const providerLabel =
    status.provider === 'vercel' ? t('deploy.providerVercel') : t('deploy.providerCloudflare')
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
      if (evt.status === 'connected' || evt.status === 'ready') {
        onChanged()
      }
    })
  }, [onChanged, status.provider])

  const authSourceLabel = () => {
    if (status.auth_source === 'token') return t('deploy.authSourceToken')
    if (status.auth_source === 'cli') return t('deploy.authSourceCli')
    if (status.auth_source === 'env') return t('deploy.authSourceEnv')
    return ''
  }

  const handleBrowserLogin = async () => {
    if (readOnly) return
    setCliLoading(true)
    try {
      const res = await startDeployCliLogin(status.provider)
      setCliResult(res)
      if (res.status === 'connected') {
        onChanged()
      }
    } catch {
      pushToast({ tone: 'error', title: t('deploy.actionError') })
    } finally {
      setCliLoading(false)
    }
  }

  const handleConnectToken = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!tokenValue.trim() || readOnly) return
    setVerifying(true)
    try {
      await connectDeployProvider(status.provider, {
        token: tokenValue.trim(),
        account_id: selectedAccountId || undefined,
      })
      setTokenValue('')
      setTokenOpen(false)
      setCliResult(null)
      onChanged()
      pushToast({
        tone: 'success',
        title: t('deploy.connectedToast', { provider: providerLabel }),
      })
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
      pushToast({
        tone: 'info',
        title: t('deploy.disconnectedToast', { provider: providerLabel }),
      })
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
      pushToast({ tone: 'success', title: t('common.copied') })
      setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1500)
    } catch {
      pushToast({ tone: 'error', title: t('deploy.actionError') })
    }
  }

  const accountOptions = (status.accounts ?? []).map((acc) => ({
    value: acc.id,
    label: acc.name,
  }))

  const badgeTone = status.connected ? 'ok' : status.cli_installed ? 'signal' : 'neutral'
  const badgeText = status.connected
    ? t('deploy.statusConnected')
    : status.cli_installed
      ? t('deploy.statusCliDetected')
      : t('deploy.statusDisconnected')

  const commandHint = cliResult?.command_hint || DEFAULT_CLI_HINTS[status.provider]

  return (
    <article
      data-testid={`deploy-provider-card-${status.provider}`}
      className="weft-card flex flex-col justify-between gap-3.5 rounded-[16px] border border-[var(--line)] bg-[var(--bg-surface)] p-4"
    >
      <div className="space-y-3">
        {/* Header: Brand Mark + Title + Connection Status */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] border border-[var(--line)] bg-[var(--bg-canvas)] text-[var(--ink)]">
              {status.provider === 'vercel' ? (
                <Triangle className="h-3.5 w-3.5 fill-current" />
              ) : (
                <Cloud className="h-4 w-4" />
              )}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="truncate text-[14px] font-semibold tracking-tight text-[var(--ink)]">
                  {providerLabel}
                </h3>
                <Badge tone={badgeTone} className="text-[10px]">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      status.connected
                        ? 'bg-[var(--ok)]'
                        : status.cli_installed
                          ? 'bg-[var(--signal)]'
                          : 'bg-[var(--ink-3)]'
                    }`}
                  />
                  {badgeText}
                </Badge>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--ink-3)]">
                <span>
                  {status.cli_installed
                    ? t('deploy.cliVersion', { version: status.cli_version || 'ok' })
                    : t('deploy.cliNotInstalled')}
                </span>
                {status.account_label && <span>· {status.account_label}</span>}
                {status.connected && authSourceLabel() && <span>· {authSourceLabel()}</span>}
              </div>
            </div>
          </div>

          {status.connected && !readOnly && (
            <Button
              size="xs"
              variant="ghost"
              disabled={disconnecting}
              data-testid={`deploy-disconnect-${status.provider}`}
              onClick={() => void handleDisconnect()}
            >
              <Unplug className="h-3 w-3" />
              <span>{t('deploy.disconnect')}</span>
            </Button>
          )}
        </div>

        {/* Team / Account Selector */}
        {accountOptions.length > 0 && (
          <div className="flex items-center gap-2">
            <span className="shrink-0 text-[11px] text-[var(--ink-2)]">
              {t('deploy.accountSelectLabel')}
            </span>
            <CustomSelect
              value={selectedAccountId || status.selected_account_id || accountOptions[0]?.value || ''}
              onChange={onSelectAccount}
              options={accountOptions}
              variant="compact"
              ariaLabel={t('deploy.accountSelectLabel')}
              dataTestId={`deploy-account-select-${status.provider}`}
              className="flex-1"
            />
          </div>
        )}

        {/* Dual Instant Login Buttons */}
        {!readOnly && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="xs"
              variant={status.connected ? 'secondary' : 'primary'}
              disabled={cliLoading}
              data-testid={`deploy-cli-login-${status.provider}`}
              onClick={() => void handleBrowserLogin()}
            >
              {cliLoading ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Globe className="h-3 w-3" />
              )}
              <span>{t('deploy.browserLogin')}</span>
            </Button>
            <Button
              size="xs"
              variant="secondary"
              data-testid={`deploy-token-toggle-${status.provider}`}
              onClick={() => setTokenOpen((v) => !v)}
            >
              <KeyRound className="h-3 w-3" />
              <span>{t('deploy.pasteToken')}</span>
            </Button>
          </div>
        )}

        {/* Browser CLI Login Guidance Panel */}
        {cliResult && (
          <div
            data-testid={`deploy-cli-panel-${status.provider}`}
            className="space-y-2 rounded-[12px] border border-[var(--line)] bg-[var(--bg-canvas)] p-3 text-xs"
          >
            <div className="font-medium text-[var(--ink)]">{t('deploy.cliLoginTitle')}</div>
            {cliResult.login_url ? (
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={cliResult.login_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid={`deploy-cli-url-${status.provider}`}
                  className="inline-flex items-center gap-1 rounded-[8px] bg-[var(--accent)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent-fg)] hover:opacity-90"
                >
                  <span>{t('deploy.cliLoginOpenUrl')}</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
                {cliResult.user_code && (
                  <button
                    type="button"
                    onClick={() => void handleCopy('code', cliResult.user_code!)}
                    className="inline-flex items-center gap-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 py-1 font-mono text-[11px] font-semibold text-[var(--ink)] cursor-pointer"
                  >
                    <span className="text-[var(--ink-3)] font-sans font-normal">
                      {t('deploy.cliLoginCode')}:
                    </span>
                    <span>{cliResult.user_code}</span>
                    {copiedKey === 'code' ? (
                      <Check className="h-3 w-3 text-[var(--ok)]" />
                    ) : (
                      <Copy className="h-3 w-3 text-[var(--ink-3)]" />
                    )}
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-1.5">
                <p className="text-[11px] leading-relaxed text-[var(--ink-2)]">
                  {cliResult.message || t('deploy.cliInstallHint')}
                </p>
                <div className="flex items-center justify-between gap-2 rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 py-1.5">
                  <code className="flex items-center gap-1.5 truncate font-mono text-[11px] text-[var(--ink)]">
                    <Terminal className="h-3 w-3 shrink-0 text-[var(--ink-3)]" />
                    <span className="truncate">{commandHint}</span>
                  </code>
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => void handleCopy('cmd', commandHint)}
                  >
                    {copiedKey === 'cmd' ? (
                      <Check className="h-3 w-3 text-[var(--ok)]" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Inline Secure Token Connect Panel */}
        {tokenOpen && !readOnly && (
          <form
            data-testid={`deploy-token-form-${status.provider}`}
            onSubmit={(e) => void handleConnectToken(e)}
            className="space-y-2 rounded-[12px] border border-[var(--line)] bg-[var(--bg-canvas)] p-3"
          >
            <div className="flex items-center justify-between gap-2">
              <a
                href={tokenUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--signal)] hover:underline"
              >
                <span>{t('deploy.getTokenLink', { provider: providerLabel })}</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="password"
                autoComplete="off"
                data-testid={`deploy-token-input-${status.provider}`}
                value={tokenValue}
                onChange={(e) => setTokenValue(e.target.value)}
                placeholder={t('deploy.tokenInputPlaceholder')}
                className="h-8 min-w-0 flex-1 rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 font-mono text-xs text-[var(--ink)] placeholder:font-sans placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
              />
              <Button
                type="submit"
                size="sm"
                variant="primary"
                disabled={verifying || !tokenValue.trim()}
                data-testid={`deploy-token-submit-${status.provider}`}
              >
                {verifying ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
                <span>{verifying ? t('deploy.verifying') : t('deploy.verifyAndConnect')}</span>
              </Button>
            </div>
          </form>
        )}
      </div>
    </article>
  )
}
