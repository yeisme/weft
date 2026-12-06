import { useMemo, useState } from 'react'
import { GitBranch, Globe, KeyRound, Plus } from 'lucide-react'
import { createRemoteSource } from '../../api/endpoints/remotes'
import type { RemoteSourceDTO, RemoteTier } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { CustomSelect, type CustomSelectOption } from '../../components/ui/CustomSelect'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'

interface AddRemoteSourceModalProps {
  open: boolean
  onClose: () => void
  onCreated: (source: RemoteSourceDTO) => void
}

export function AddRemoteSourceModal(props: AddRemoteSourceModalProps) {
  if (!props.open) return null
  return <AddRemoteSourceDialog {...props} />
}

function AddRemoteSourceDialog({ open, onClose, onCreated }: AddRemoteSourceModalProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
  const pushToast = useUIStore((s) => s.pushToast)

  const [kind, setKind] = useState<'git' | 'registry_http'>('git')
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [branchOrTag, setBranchOrTag] = useState('main')
  const [tier, setTier] = useState<RemoteTier>('community')
  const [authMode, setAuthMode] = useState('none')
  const [token, setToken] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const tierOptions = useMemo<CustomSelectOption[]>(
    () => [
      { value: 'community', label: isZh ? '社区源' : 'Community' },
      { value: 'free', label: isZh ? '免费源' : 'Free' },
      { value: 'pro', label: 'Pro' },
      { value: 'team', label: isZh ? '团队私有' : 'Team' },
    ],
    [isZh],
  )

  const authOptions = useMemo<CustomSelectOption[]>(
    () => [
      { value: 'none', label: isZh ? '无需凭证（公开源）' : 'None (Public)' },
      { value: 'bearer', label: 'Bearer Token / License Key' },
      { value: 'header_token', label: isZh ? '自定义 Header Token' : 'Header Token' },
    ],
    [isZh],
  )

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim() || !url.trim() || submitting) return
    setSubmitting(true)
    setError('')
    try {
      const created = await createRemoteSource({
        name: name.trim(),
        kind,
        url: url.trim(),
        branch_or_tag: kind === 'git' ? branchOrTag.trim() || 'main' : undefined,
        tier,
        auth_mode: authMode,
        token: authMode !== 'none' && token.trim() ? token.trim() : undefined,
      })
      pushToast({ tone: 'success', title: t('templates.remoteAddedToast'), description: created.name })
      onCreated(created)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      widthClass="max-w-lg"
      title={t('templates.addRemoteTitle')}
      subtitle={t('templates.addRemoteSubtitle')}
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 text-xs">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            data-testid="remote-kind-git"
            onClick={() => setKind('git')}
            className={`flex items-center justify-center gap-2 rounded-2xl px-3.5 py-2.5 font-medium transition-all cursor-pointer ${
              kind === 'git'
                ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                : 'bg-[var(--bg-well)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <GitBranch className="h-4 w-4" />
            <span>{isZh ? 'Git 模板仓库' : 'Git Repository'}</span>
          </button>
          <button
            type="button"
            data-testid="remote-kind-http"
            onClick={() => setKind('registry_http')}
            className={`flex items-center justify-center gap-2 rounded-2xl px-3.5 py-2.5 font-medium transition-all cursor-pointer ${
              kind === 'registry_http'
                ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                : 'bg-[var(--bg-well)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <Globe className="h-4 w-4" />
            <span>{isZh ? 'HTTP 商业市场源' : 'HTTP Registry Feed'}</span>
          </button>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="remote-name"
            className="block text-[11px] font-medium text-[var(--text-secondary)]"
          >
            {t('templates.remoteName')}
          </label>
          <input
            id="remote-name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={isZh ? '例如：团队私密分镜库 / 工作室 Pro 市场' : 'e.g. Studio Drama Market'}
            className="weft-well h-10 w-full rounded-xl px-3.5 text-xs"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="remote-url"
            className="block text-[11px] font-medium text-[var(--text-secondary)]"
          >
            {kind === 'git' ? 'Git URL (HTTPS / SSH)' : 'Registry Feed URL (HTTPS)'}
          </label>
          <input
            id="remote-url"
            required
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder={
              kind === 'git'
                ? 'https://github.com/org/drama-prompt-templates.git'
                : 'https://registry.example.com/weft-catalog.json'
            }
            className="weft-well h-10 w-full rounded-xl px-3.5 font-mono text-xs"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {kind === 'git' && (
            <div className="space-y-1.5">
              <label
                htmlFor="remote-branch"
                className="block text-[11px] font-medium text-[var(--text-secondary)]"
              >
                {t('templates.remoteBranch')}
              </label>
              <input
                id="remote-branch"
                value={branchOrTag}
                onChange={(e) => setBranchOrTag(e.target.value)}
                placeholder="main"
                className="weft-well h-10 w-full rounded-xl px-3.5 font-mono text-xs"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
              {t('templates.remoteTier')}
            </span>
            <CustomSelect
              variant="well"
              value={tier}
              options={tierOptions}
              ariaLabel={t('templates.remoteTier')}
              onChange={(val) => setTier(val as RemoteTier)}
              className="w-full"
            />
          </div>
        </div>

        <div className="space-y-2 rounded-2xl bg-[var(--bg-well)] p-3.5">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
            <KeyRound className="h-3.5 w-3.5" />
            <span>{t('templates.remoteAuthMode')}</span>
          </div>
          <CustomSelect
            variant="compact"
            value={authMode}
            options={authOptions}
            ariaLabel={t('templates.remoteAuthMode')}
            onChange={setAuthMode}
            className="w-full"
          />
          {authMode !== 'none' && (
            <div className="space-y-1 pt-1">
              <input
                type="password"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder={t('templates.remoteTokenPlaceholder')}
                className="weft-well h-9 w-full rounded-xl px-3 font-mono text-xs"
              />
              <p className="text-[10px] text-[var(--text-muted)]">
                {t('templates.remoteTokenSafeNote')}
              </p>
            </div>
          )}
        </div>

        {error && (
          <p className="rounded-2xl bg-[var(--danger-bg)] px-4 py-2.5 text-[11px] text-[var(--danger)]">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" size="sm" onClick={onClose}>
            {t('library.cancel')}
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            disabled={!name.trim() || !url.trim() || submitting}
            data-testid="add-remote-submit-btn"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{submitting ? t('newSol.creating') : t('templates.addRemoteBtn')}</span>
          </Button>
        </div>
      </form>
    </Modal>
  )
}
