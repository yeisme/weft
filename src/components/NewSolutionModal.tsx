import { useState } from 'react'
import { X } from 'lucide-react'
import { api } from '../api'
import type { SolutionDetail } from '../types'

interface Props {
  projectId: string
  onClose: () => void
  onCreated: (detail: SolutionDetail) => void
}

export function NewSolutionModal({ projectId, onClose, onCreated }: Props) {
  const [category, setCategory] = useState('image')
  const [id, setId] = useState('')
  const [titleZh, setTitleZh] = useState('')
  const [titleEn, setTitleEn] = useState('')
  const [summaryZh, setSummaryZh] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setSaving(true)
    const cleanId = id.trim()
    const cleanCat = category.trim()
    const solutionObj = {
      schema_version: 'promptrepo.solution.v0.1',
      package_id: cleanCat,
      id: cleanId,
      version: '1.0.0',
      category: cleanCat,
      tags: [`category:${cleanCat}`, `modality:${cleanCat}`, 'job:generate'],
      capabilities: [cleanCat],
      rights: 'internal',
      maturity: 'exploratory',
      locales: {
        'zh-CN': {
          title: titleZh.trim() || cleanId,
          summary: summaryZh.trim() || '新建模板方案',
          usage: '在设计器中补充变量契约与提示词正文',
        },
        en: {
          title: titleEn.trim() || cleanId,
          summary: summaryZh.trim() || 'New template solution',
        },
      },
      templates: [
        {
          role: 'main',
          locale: 'zh-CN',
          path: `solutions/${cleanCat}/${cleanId}/prompts/main.zh-CN.md`,
        },
      ],
    }

    const contractObj = {
      schema_version: 'promptrepo.template-contract.v0.1',
      package_id: cleanCat,
      solution_id: cleanId,
      version: '1.0.0',
      role: 'main',
      locale: 'zh-CN',
      template_path: `solutions/${cleanCat}/${cleanId}/prompts/main.zh-CN.md`,
      license: 'internal',
      permissions: ['preview'],
      inputs: [
        {
          name: 'subject',
          type: 'string',
          required: true,
          examples: ['示例主体描述'],
          labels: { 'zh-CN': '主体', en: 'Subject' },
          descriptions: { 'zh-CN': '核心生成对象或主题', en: 'Core subject' },
        },
      ],
    }

    try {
      const res = await api.saveSolution(projectId, cleanCat, cleanId, {
        category: cleanCat,
        id: cleanId,
        raw_json: JSON.stringify(solutionObj, null, 2),
        contracts: [{ name: 'main.zh-CN.json', content: JSON.stringify(contractObj, null, 2) }],
        prompts: [{ name: 'main.zh-CN.md', content: '# 主提示词\n\n主体：{{subject}}\n' }],
        docs: [],
        rebuild_after: true,
      })
      onCreated(res.detail)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-900/40 p-4">
      <div className="w-full max-w-md rounded-xl border border-zinc-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-zinc-900">新建模板方案 (Solution)</h2>
          <button onClick={onClose} className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700">
            <X className="h-4 w-4" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="space-y-3.5 p-5 text-sm">
          {error && <div className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</div>}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700">分类 Category *</label>
              <input
                required
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="image"
                className="w-full rounded-lg border border-zinc-300 px-3 py-1.5 font-mono text-xs focus:border-zinc-900 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700">方案 ID *</label>
              <input
                required
                value={id}
                onChange={(e) => setId(e.target.value)}
                placeholder="hero-key-visual"
                className="w-full rounded-lg border border-zinc-300 px-3 py-1.5 font-mono text-xs focus:border-zinc-900 focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700">中文标题</label>
            <input
              value={titleZh}
              onChange={(e) => setTitleZh(e.target.value)}
              placeholder="主视觉海报模板"
              className="w-full rounded-lg border border-zinc-300 px-3 py-1.5 text-xs focus:border-zinc-900 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700">英文标题</label>
            <input
              value={titleEn}
              onChange={(e) => setTitleEn(e.target.value)}
              placeholder="Hero Key Visual Template"
              className="w-full rounded-lg border border-zinc-300 px-3 py-1.5 text-xs focus:border-zinc-900 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700">简介</label>
            <input
              value={summaryZh}
              onChange={(e) => setSummaryZh(e.target.value)}
              placeholder="一句话说明适用场景与输出物"
              className="w-full rounded-lg border border-zinc-300 px-3 py-1.5 text-xs focus:border-zinc-900 focus:outline-none"
            />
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
              {saving ? '创建并重建索引...' : '创建模板'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
