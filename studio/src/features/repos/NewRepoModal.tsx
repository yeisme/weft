import { useState } from 'react'
import { FolderOpen } from 'lucide-react'
import { registerRepo } from '../../api/endpoints/repos'
import type { RepoDTO } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { host } from '../../host'

interface NewRepoModalProps {
  open: boolean
  onClose: () => void
  onCreated: (repo: RepoDTO) => void
}

export function NewRepoModal({ open, onClose, onCreated }: NewRepoModalProps) {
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
      title="Register Template Repository"
      subtitle="Uses server-allowlisted workspace root aliases — host absolute paths are never exposed."
    >
      <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
        {error && (
          <div className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-[var(--danger)]">
            {error}
          </div>
        )}

        {host.caps.nativeDialogs && (
          <div className="flex items-center justify-between rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 py-2.5">
            <span className="text-[var(--text-secondary)]">
              Authorize a local repository folder via native dialog
            </span>
            <Button variant="secondary" size="xs" onClick={() => void handleNativePick()}>
              <FolderOpen className="h-3.5 w-3.5" />
              Pick Folder…
            </Button>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block font-medium text-[var(--text-secondary)]">
              Repository ID *
            </label>
            <input
              required
              value={id}
              onChange={(e) => setId(e.target.value)}
              placeholder="team-templates"
              className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-[var(--text-secondary)]">
              Display Label *
            </label>
            <input
              required
              value={displayLabel}
              onChange={(e) => setDisplayLabel(e.target.value)}
              placeholder="Team Prompt Templates"
              className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block font-medium text-[var(--text-secondary)]">
              Workspace Root Alias
            </label>
            <input
              value={rootAlias}
              onChange={(e) => setRootAlias(e.target.value)}
              placeholder="workspace"
              className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-[var(--text-secondary)]">
              Relative Subdirectory
            </label>
            <input
              value={relSubdir}
              onChange={(e) => setRelSubdir(e.target.value)}
              placeholder="prompt-templates"
              className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)] focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block font-medium text-[var(--text-secondary)]">Description</label>
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Shared prompt templates repository"
            className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block font-medium text-[var(--text-secondary)]">
              Remote SSH Host (optional)
            </label>
            <input
              value={remoteHost}
              onChange={(e) => setRemoteHost(e.target.value)}
              placeholder="build-host.internal"
              className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-[var(--text-secondary)]">
              Remote Git Ref (optional)
            </label>
            <input
              value={remoteRef}
              onChange={(e) => setRemoteRef(e.target.value)}
              placeholder="origin/main"
              className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)] focus:outline-none"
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
            Scaffold standard repository layout
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={initGit}
              onChange={(e) => setInitGit(e.target.checked)}
            />
            Initialize Git repository
          </label>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[var(--border-hairline)] pt-3">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" disabled={saving}>
            {saving ? 'Registering…' : 'Register Repository'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
