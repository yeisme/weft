import { useState } from 'react'
import { FolderOpen } from 'lucide-react'
import { registerRepo } from '../../api/endpoints/repos'
import type { RepoDTO } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { host } from '../../host'
import { useI18n } from '../../i18n'

interface NewRepoModalProps {
  open: boolean
  onClose: () => void
  onCreated: (repo: RepoDTO) => void
}

export function NewRepoModal({ open, onClose, onCreated }: NewRepoModalProps) {
  const { locale } = useI18n()
  const isZh = locale === 'zh-CN'

  const [id, setId] = useState('')
  const [displayLabel, setDisplayLabel] = useState('')
  const [description, setDescription] = useState('')
  const [rootAlias, setRootAlias] = useState('workspace')
  const [relSubdir, setRelSubdir] = useState('')
  const [remoteHost, setRemoteHost] = useState('')
  const [remoteRef, setRemoteRef] = useState('')
  const [scaffold, setScaffold] = useState(false)
  const [initGit, setInitGit] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const handleNativePick = async () => {
    setError('')
    try {
      const grant = await host.pickRepository()
      if (grant) {
        onCreated({ id: grant.repo_id, display_label: grant.display_label })
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setSaving(true)
    try {
      const created = await registerRepo({
        id: id.trim() || undefined,
        display_label: displayLabel.trim() || id.trim() || undefined,
        description: description.trim() || undefined,
        root_alias: rootAlias.trim() || undefined,
        rel_subdir: relSubdir.trim() || undefined,
        remote_host: remoteHost.trim() || undefined,
        remote_ref: remoteRef.trim() || undefined,
        scaffold,
        init_git: initGit,
      })
      onCreated(created)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isZh ? '注册模板仓库' : 'Register Template Repository'}
      subtitle={
        isZh
          ? '使用服务端白名单工作区根别名，不暴露宿主机绝对路径。'
          : 'Uses server-allowlisted workspace root aliases — host absolute paths are never exposed.'
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-xs">
        {error && (
          <div className="rounded-2xl bg-[var(--danger-bg)] px-3.5 py-2.5 text-[var(--danger)]">
            {error}
          </div>
        )}

        {host.caps.nativeDialogs && (
          <div className="flex items-center justify-between rounded-2xl bg-[var(--bg-elevated)] px-4 py-3">
            <span className="text-[var(--text-secondary)]">
              {isZh ? '通过本地文件夹对话框授权仓库目录' : 'Authorize a local repository folder via native dialog'}
            </span>
            <Button variant="secondary" size="xs" onClick={() => void handleNativePick()}>
              <FolderOpen className="h-3.5 w-3.5" />
              {isZh ? '选择文件夹…' : 'Pick Folder…'}
            </Button>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1.5 block font-medium text-[var(--text-secondary)]">
              {isZh ? '仓库 ID *' : 'Repository ID *'}
            </label>
            <input
              required
              value={id}
              onChange={(e) => setId(e.target.value)}
              placeholder="team-templates"
              className="weft-well h-10 w-full rounded-xl px-3 font-mono text-xs text-[var(--text-primary)] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1.5 block font-medium text-[var(--text-secondary)]">
              {isZh ? '显示名称 *' : 'Display Label *'}
            </label>
            <input
              required
              value={displayLabel}
              onChange={(e) => setDisplayLabel(e.target.value)}
              placeholder={isZh ? '团队创作配方库' : 'Team Prompt Templates'}
              className="weft-well h-10 w-full rounded-xl px-3 text-xs text-[var(--text-primary)] focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1.5 block font-medium text-[var(--text-secondary)]">
              {isZh ? '工作区根别名' : 'Workspace Root Alias'}
            </label>
            <input
              value={rootAlias}
              onChange={(e) => setRootAlias(e.target.value)}
              placeholder="workspace"
              className="weft-well h-10 w-full rounded-xl px-3 font-mono text-xs text-[var(--text-primary)] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1.5 block font-medium text-[var(--text-secondary)]">
              {isZh ? '相对子目录' : 'Relative Subdirectory'}
            </label>
            <input
              value={relSubdir}
              onChange={(e) => setRelSubdir(e.target.value)}
              placeholder="prompt-templates"
              className="weft-well h-10 w-full rounded-xl px-3 font-mono text-xs text-[var(--text-primary)] focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block font-medium text-[var(--text-secondary)]">
            {isZh ? '仓库简介' : 'Description'}
          </label>
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={isZh ? '团队共享提示词与资产配方仓库' : 'Shared prompt templates repository'}
            className="weft-well h-10 w-full rounded-xl px-3 text-xs text-[var(--text-primary)] focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1.5 block font-medium text-[var(--text-secondary)]">
              {isZh ? '远端 SSH 主机（可选）' : 'Remote SSH Host (optional)'}
            </label>
            <input
              value={remoteHost}
              onChange={(e) => setRemoteHost(e.target.value)}
              placeholder="build-host.internal"
              className="weft-well h-10 w-full rounded-xl px-3 font-mono text-xs text-[var(--text-primary)] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1.5 block font-medium text-[var(--text-secondary)]">
              {isZh ? '远端 Git 引用（可选）' : 'Remote Git Ref (optional)'}
            </label>
            <input
              value={remoteRef}
              onChange={(e) => setRemoteRef(e.target.value)}
              placeholder="origin/main"
              className="weft-well h-10 w-full rounded-xl px-3 font-mono text-xs text-[var(--text-primary)] focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 pt-1 text-[var(--text-secondary)]">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={scaffold}
              onChange={(e) => setScaffold(e.target.checked)}
            />
            {isZh ? '初始化标准仓库目录结构' : 'Scaffold standard repository layout'}
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={initGit}
              onChange={(e) => setInitGit(e.target.checked)}
            />
            {isZh ? '初始化 Git 仓库' : 'Initialize Git repository'}
          </label>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={onClose}>
            {isZh ? '取消' : 'Cancel'}
          </Button>
          <Button variant="primary" type="submit" disabled={saving}>
            {saving
              ? isZh ? '正在注册…' : 'Registering…'
              : isZh ? '注册仓库' : 'Register Repository'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
