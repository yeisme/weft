import { useState } from 'react'
import { X } from 'lucide-react'
import { api } from '../api'
import type { Project } from '../types'

interface Props {
  onClose: () => void
  onCreated: (project: Project) => void
}

export function NewProjectModal({ onClose, onCreated }: Props) {
  const [id, setId] = useState('')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [rootPath, setRootPath] = useState('')
  const [remoteHost, setRemoteHost] = useState('')
  const [remotePath, setRemotePath] = useState('')
  const [scaffold, setScaffold] = useState(true)
  const [initGit, setInitGit] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setSaving(true)
    try {
      const proj = await api.createProject({
        id: id.trim(),
        name: name.trim() || id.trim(),
        description: description.trim(),
        root_path: rootPath.trim(),
        remote_host: remoteHost.trim() || undefined,
        remote_path: remotePath.trim() || undefined,
        scaffold,
        init_git: initGit,
      })
      onCreated(proj)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-900/40 p-4">
      <div className="w-full max-w-lg rounded-xl border border-zinc-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-zinc-900">新建 / 注册模板项目</h2>
          <button onClick={onClose} className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700">
            <X className="h-4 w-4" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="space-y-3.5 p-5 text-sm">
          {error && <div className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</div>}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700">项目 ID *</label>
              <input
                required
                value={id}
                onChange={(e) => setId(e.target.value)}
                placeholder="my-prompt-templates"
                className="w-full rounded-lg border border-zinc-300 px-3 py-1.5 font-mono text-xs focus:border-zinc-900 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700">显示名称</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="My Prompt Templates"
                className="w-full rounded-lg border border-zinc-300 px-3 py-1.5 text-xs focus:border-zinc-900 focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700">本地目录（留空默认 ~/workspace/&lt;id&gt;）</label>
            <input
              value={rootPath}
              onChange={(e) => setRootPath(e.target.value)}
              placeholder="/Users/yeisme/workspace/my-prompt-templates"
              className="w-full rounded-lg border border-zinc-300 px-3 py-1.5 font-mono text-xs focus:border-zinc-900 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700">项目说明</label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="面向特定业务线的提示词模板仓库"
              className="w-full rounded-lg border border-zinc-300 px-3 py-1.5 text-xs focus:border-zinc-900 focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700">远端 SSH Host（可选）</label>
              <input
                value={remoteHost}
                onChange={(e) => setRemoteHost(e.target.value)}
                placeholder="s101"
                className="w-full rounded-lg border border-zinc-300 px-3 py-1.5 font-mono text-xs focus:border-zinc-900 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700">远端仓库路径（可选）</label>
              <input
                value={remotePath}
                onChange={(e) => setRemotePath(e.target.value)}
                placeholder="/home/yeshugen/workplace/..."
                className="w-full rounded-lg border border-zinc-300 px-3 py-1.5 font-mono text-xs focus:border-zinc-900 focus:outline-none"
              />
            </div>
          </div>
          <div className="flex items-center gap-5 pt-1 text-xs text-zinc-700">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={scaffold} onChange={(e) => setScaffold(e.target.checked)} />
              初始化标准目录脚手架 (solutions/ + catalog.json)
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={initGit} onChange={(e) => setInitGit(e.target.checked)} />
              初始化 Git (main)
            </label>
          </div>
          <div className="flex justify-end gap-2 border-t border-zinc-100 pt-3">
            <button type="button" onClick={onClose} className="rounded-lg border border-zinc-300 px-3.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50">
              取消
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-zinc-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
            >
              {saving ? '创建中...' : '确认创建'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
