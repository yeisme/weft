import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CheckCircle2,
  Code2,
  FolderGit2,
  GitBranch,
  Layers,
  Play,
  Plus,
  RefreshCw,
  Save,
  Search,
  Server,
  ShieldCheck,
  Terminal,
  Trash2,
  Wrench,
  AlertTriangle,
} from 'lucide-react'
import { api } from './api'
import { NewProjectModal } from './components/NewProjectModal'
import { NewSolutionModal } from './components/NewSolutionModal'
import type {
  CommandResult,
  CompileResponse,
  DependencyItem,
  Project,
  ProjectHealth,
  SolutionDetail,
  SolutionSummary,
} from './types'

type NavTab = 'catalog' | 'designer' | 'projects'
type EditorSubTab = 'prompt' | 'contract' | 'solution'

interface ContractInput {
  name: string
  type?: string
  required?: boolean
  examples?: string[]
  labels?: Record<string, string>
  descriptions?: Record<string, string>
}

export default function App() {
  const [tab, setTab] = useState<NavTab>('catalog')
  const [projects, setProjects] = useState<Project[]>([])
  const [activeProjectId, setActiveProjectId] = useState<string>('')
  const [health, setHealth] = useState<ProjectHealth | null>(null)
  const [deps, setDeps] = useState<DependencyItem[]>([])

  const [solutions, setSolutions] = useState<SolutionSummary[]>([])
  const [searchQ, setSearchQ] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')

  const [selectedDetail, setSelectedDetail] = useState<SolutionDetail | null>(null)
  const [editorTab, setEditorTab] = useState<EditorSubTab>('prompt')
  const [draftSolutionJSON, setDraftSolutionJSON] = useState('')
  const [draftPrompts, setDraftPrompts] = useState<{ name: string; content: string }[]>([])
  const [activePromptIdx, setActivePromptIdx] = useState(0)
  const [draftContracts, setDraftContracts] = useState<{ name: string; content: string }[]>([])
  const [activeContractIdx, setActiveContractIdx] = useState(0)

  const [compileVars, setCompileVars] = useState<Record<string, string>>({})
  const [compileResult, setCompileResult] = useState<CompileResponse | null>(null)

  const [cmdLog, setCmdLog] = useState<CommandResult | null>(null)
  const [busyAction, setBusyAction] = useState<string>('')
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null)

  const [showNewProject, setShowNewProject] = useState(false)
  const [showNewSolution, setShowNewSolution] = useState(false)

  const notify = (type: 'ok' | 'err', msg: string) => {
    setToast({ type, msg })
    setTimeout(() => setToast(null), 4000)
  }

  const loadProjects = useCallback(async () => {
    try {
      const res = await api.listProjects()
      setProjects(res.items)
      if (res.items.length > 0 && !activeProjectId) {
        setActiveProjectId(res.items[0].id)
      }
    } catch (err) {
      notify('err', `无法连接后端服务: ${err instanceof Error ? err.message : String(err)}`)
    }
  }, [activeProjectId])

  const loadHealthAndSolutions = useCallback(async (projId: string, remote = false) => {
    if (!projId) return
    try {
      const [h, sols] = await Promise.all([
        api.projectHealth(projId, remote),
        api.listSolutions(projId),
      ])
      setHealth(h)
      setSolutions(sols.items)
    } catch (err) {
      notify('err', err instanceof Error ? err.message : String(err))
    }
  }, [])

  useEffect(() => {
    loadProjects()
    api.dependencies().then((r) => setDeps(r.items)).catch(() => {})
  }, [loadProjects])

  useEffect(() => {
    if (activeProjectId) {
      loadHealthAndSolutions(activeProjectId, false)
    }
  }, [activeProjectId, loadHealthAndSolutions])

  const openSolution = async (category: string, id: string) => {
    if (!activeProjectId) return
    try {
      const detail = await api.getSolution(activeProjectId, category, id)
      hydrateDesigner(detail)
      setTab('designer')
    } catch (err) {
      notify('err', err instanceof Error ? err.message : String(err))
    }
  }

  const hydrateDesigner = (detail: SolutionDetail) => {
    setSelectedDetail(detail)
    setDraftSolutionJSON(detail.raw_json)
    setDraftPrompts(detail.prompts.map((p) => ({ name: p.name, content: p.content })))
    setActivePromptIdx(0)
    setDraftContracts(detail.contracts.map((c) => ({ name: c.name, content: c.raw })))
    setActiveContractIdx(0)

    const initialVars: Record<string, string> = {}
    const firstContract = detail.contracts[0]
    if (firstContract?.content && Array.isArray(firstContract.content.inputs)) {
      for (const inp of firstContract.content.inputs as ContractInput[]) {
        if (inp.name) {
          initialVars[inp.name] = inp.examples?.[0] || ''
        }
      }
    }
    setCompileVars(initialVars)
    setCompileResult(null)
  }

  const activePromptContent = draftPrompts[activePromptIdx]?.content || ''

  const contractInputs: ContractInput[] = useMemo(() => {
    const raw = draftContracts[activeContractIdx]?.content
    if (!raw) return []
    try {
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed.inputs) ? parsed.inputs : []
    } catch {
      return []
    }
  }, [draftContracts, activeContractIdx])

  useEffect(() => {
    if (tab !== 'designer' || !activePromptContent) return
    const timer = setTimeout(() => {
      api.compile(activePromptContent, compileVars).then(setCompileResult).catch(() => {})
    }, 180)
    return () => clearTimeout(timer)
  }, [tab, activePromptContent, compileVars])

  const handleSaveSolution = async () => {
    if (!selectedDetail || !activeProjectId) return
    setBusyAction('save')
    try {
      const res = await api.saveSolution(
        activeProjectId,
        selectedDetail.summary.category,
        selectedDetail.summary.id,
        {
          category: selectedDetail.summary.category,
          id: selectedDetail.summary.id,
          raw_json: draftSolutionJSON,
          contracts: draftContracts,
          prompts: draftPrompts,
          docs: selectedDetail.docs.map((d) => ({ name: d.name, content: d.content })),
          rebuild_after: true,
        },
      )
      hydrateDesigner(res.detail)
      if (res.build_result) setCmdLog(res.build_result)
      await loadHealthAndSolutions(activeProjectId, false)
      notify('ok', '已保存方案并重建 catalog.json')
    } catch (err) {
      notify('err', err instanceof Error ? err.message : String(err))
    } finally {
      setBusyAction('')
    }
  }

  const runAction = async (label: string, fn: () => Promise<CommandResult>, refreshRemote = false) => {
    setBusyAction(label)
    try {
      const res = await fn()
      setCmdLog(res)
      notify(res.ok ? 'ok' : 'err', res.ok ? `${label} 成功` : `${label} 失败 (exit ${res.exit_code})`)
      if (activeProjectId) {
        await loadHealthAndSolutions(activeProjectId, refreshRemote)
      }
    } catch (err) {
      notify('err', err instanceof Error ? err.message : String(err))
    } finally {
      setBusyAction('')
    }
  }

  const categories = useMemo(() => {
    const set = new Set(solutions.map((s) => s.category))
    return Array.from(set).sort()
  }, [solutions])

  const filteredSolutions = useMemo(() => {
    const q = searchQ.trim().toLowerCase()
    return solutions.filter((s) => {
      if (categoryFilter && s.category !== categoryFilter) return false
      if (!q) return true
      const zh = s.locales?.['zh-CN']
      const en = s.locales?.en
      return (
        s.id.toLowerCase().includes(q) ||
        (zh?.title || '').toLowerCase().includes(q) ||
        (zh?.summary || '').toLowerCase().includes(q) ||
        (en?.title || '').toLowerCase().includes(q) ||
        (s.tags || []).some((t) => t.toLowerCase().includes(q))
      )
    })
  }, [solutions, searchQ, categoryFilter])

  const activeProject = projects.find((p) => p.id === activeProjectId)

  return (
    <div className="flex h-screen overflow-hidden bg-zinc-50 text-zinc-900">
      {/* Sidebar */}
      <aside className="flex w-72 shrink-0 flex-col border-r border-zinc-200 bg-white">
        <div className="border-b border-zinc-200 px-4 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-zinc-900 text-white">
                <Layers className="h-4 w-4" />
              </div>
              <div>
                <div className="text-sm font-semibold tracking-tight">Template Studio</div>
                <div className="text-[11px] text-zinc-500">模板项目设计管理客户端</div>
              </div>
            </div>
          </div>

          {/* Project Selector */}
          <div className="mt-4 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-medium text-zinc-500">
              <span>当前模板项目</span>
              <button
                onClick={() => setShowNewProject(true)}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-zinc-700 hover:bg-zinc-100"
              >
                <Plus className="h-3 w-3" /> 新建
              </button>
            </div>
            <select
              value={activeProjectId}
              onChange={(e) => setActiveProjectId(e.target.value)}
              className="w-full rounded-lg border border-zinc-300 bg-zinc-50 px-2.5 py-1.5 text-xs font-medium text-zinc-900 focus:border-zinc-900 focus:outline-none"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            {health && (
              <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-2.5 text-[11px] text-zinc-600">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 font-mono text-zinc-800">
                    <GitBranch className="h-3 w-3" />
                    {health.git_branch || 'no-git'} @ {health.git_head || '-'}
                  </span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                      health.validation_ok ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {health.validation_ok ? 'Valid' : 'Check'}
                  </span>
                </div>
                <div className="mt-1.5 flex items-center justify-between text-zinc-500">
                  <span>{health.solution_count} 个模板方案</span>
                  {health.remote_host && (
                    <span className="font-mono">
                      {health.remote_host}: {health.remote_head ? (health.in_sync ? '已对齐' : health.remote_head) : '未探测'}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Navigation */}
        <nav className="flex-1 space-y-1 p-3">
          <button
            onClick={() => setTab('catalog')}
            className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition ${
              tab === 'catalog' ? 'bg-zinc-900 text-white' : 'text-zinc-700 hover:bg-zinc-100'
            }`}
          >
            <Search className="h-4 w-4" />
            模板库 (Catalog)
            <span className="ml-auto rounded bg-white/15 px-1.5 py-0.5 text-[10px]">{solutions.length}</span>
          </button>
          <button
            onClick={() => setTab('designer')}
            className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition ${
              tab === 'designer' ? 'bg-zinc-900 text-white' : 'text-zinc-700 hover:bg-zinc-100'
            }`}
          >
            <Code2 className="h-4 w-4" />
            模板设计器 (Designer)
          </button>
          <button
            onClick={() => setTab('projects')}
            className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition ${
              tab === 'projects' ? 'bg-zinc-900 text-white' : 'text-zinc-700 hover:bg-zinc-100'
            }`}
          >
            <FolderGit2 className="h-4 w-4" />
            项目与同步 (Projects & Sync)
          </button>
        </nav>

        {/* Quick Actions Footer */}
        <div className="border-t border-zinc-200 p-3 space-y-1.5">
          <button
            disabled={!activeProjectId || !!busyAction}
            onClick={() => runAction('Catalog 校验', () => api.validateProject(activeProjectId))}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            一键校验 (Validate)
          </button>
          <button
            disabled={!activeProjectId || !!busyAction}
            onClick={() => runAction('重建 Catalog', () => api.buildCatalog(activeProjectId))}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
          >
            <Wrench className="h-3.5 w-3.5" />
            重建索引 (Build Catalog)
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex flex-1 flex-col overflow-hidden">
        {toast && (
          <div
            className={`mx-6 mt-4 flex items-center gap-2 rounded-lg border px-4 py-2.5 text-xs font-medium ${
              toast.type === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-red-200 bg-red-50 text-red-900'
            }`}
          >
            {toast.type === 'ok' ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
            {toast.msg}
          </div>
        )}

        {/* TAB 1: CATALOG */}
        {tab === 'catalog' && (
          <div className="flex flex-1 flex-col overflow-hidden p-6">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-lg font-semibold text-zinc-900">模板方案库</h1>
                <p className="text-xs text-zinc-500">
                  浏览、筛选并进入可视化设计器编辑 solution.json、变量契约与多语言提示词。
                </p>
              </div>
              <button
                disabled={!activeProjectId}
                onClick={() => setShowNewSolution(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" /> 新建模板方案
              </button>
            </div>

            <div className="mb-4 flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[240px]">
                <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-400" />
                <input
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder="搜索 ID、中文/英文标题、标签..."
                  className="w-full rounded-lg border border-zinc-300 bg-white py-2 pl-8 pr-3 text-xs focus:border-zinc-900 focus:outline-none"
                />
              </div>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-700 focus:border-zinc-900 focus:outline-none"
              >
                <option value="">全部分类 ({solutions.length})</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex-1 overflow-y-auto">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {filteredSolutions.map((sol) => {
                  const zh = sol.locales?.['zh-CN']
                  const en = sol.locales?.en
                  return (
                    <div
                      key={`${sol.category}/${sol.id}`}
                      onClick={() => openSolution(sol.category, sol.id)}
                      className="group cursor-pointer rounded-xl border border-zinc-200 bg-white p-4 transition hover:border-zinc-900 hover:shadow-sm"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="rounded bg-zinc-100 px-2 py-0.5 font-mono text-[10px] font-medium text-zinc-700">
                          {sol.category}
                        </span>
                        <span className="font-mono text-[10px] text-zinc-400">v{sol.version}</span>
                      </div>
                      <h3 className="mt-2 text-sm font-semibold text-zinc-900 group-hover:text-zinc-950">
                        {zh?.title || en?.title || sol.id}
                      </h3>
                      <div className="mt-0.5 font-mono text-[11px] text-zinc-400">{sol.id}</div>
                      <p className="mt-2 line-clamp-2 text-xs text-zinc-600">
                        {zh?.summary || en?.summary || '暂无简介'}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-1">
                        {(sol.tags || []).slice(0, 3).map((t) => (
                          <span key={t} className="rounded bg-zinc-50 px-1.5 py-0.5 text-[10px] text-zinc-500 border border-zinc-200/70">
                            {t}
                          </span>
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: DESIGNER */}
        {tab === 'designer' && (
          <div className="flex flex-1 flex-col overflow-hidden">
            {!selectedDetail ? (
              <div className="flex flex-1 flex-col items-center justify-center text-center p-8">
                <Code2 className="h-10 w-10 text-zinc-300" />
                <p className="mt-3 text-sm font-medium text-zinc-700">请先从「模板库」选择一个模板方案</p>
                <button
                  onClick={() => setTab('catalog')}
                  className="mt-3 rounded-lg bg-zinc-900 px-4 py-1.5 text-xs font-medium text-white"
                >
                  前往模板库
                </button>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between border-b border-zinc-200 bg-white px-6 py-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-zinc-100 px-2 py-0.5 font-mono text-[11px] text-zinc-700">
                        {selectedDetail.summary.category}
                      </span>
                      <h2 className="text-sm font-semibold text-zinc-900">
                        {selectedDetail.summary.locales?.['zh-CN']?.title || selectedDetail.summary.id}
                      </h2>
                      <span className="font-mono text-xs text-zinc-400">({selectedDetail.summary.id})</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      disabled={!!busyAction}
                      onClick={handleSaveSolution}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
                    >
                      <Save className="h-3.5 w-3.5" />
                      {busyAction === 'save' ? '保存中...' : '保存并重建 Catalog'}
                    </button>
                  </div>
                </div>

                <div className="grid flex-1 grid-cols-1 lg:grid-cols-2 overflow-hidden">
                  {/* Left: Editor */}
                  <div className="flex flex-col border-r border-zinc-200 bg-white overflow-hidden">
                    <div className="flex items-center gap-1 border-b border-zinc-200 px-4 pt-2">
                      {(['prompt', 'contract', 'solution'] as EditorSubTab[]).map((t) => (
                        <button
                          key={t}
                          onClick={() => setEditorTab(t)}
                          className={`border-b-2 px-3 py-2 text-xs font-medium transition ${
                            editorTab === t
                              ? 'border-zinc-900 text-zinc-900'
                              : 'border-transparent text-zinc-500 hover:text-zinc-800'
                          }`}
                        >
                          {t === 'prompt' ? 'Prompt 模板' : t === 'contract' ? 'Contract 变量契约' : 'solution.json'}
                        </button>
                      ))}
                    </div>

                    {editorTab === 'prompt' && (
                      <div className="flex flex-1 flex-col overflow-hidden p-4">
                        <div className="mb-2 flex items-center gap-2">
                          {draftPrompts.map((p, idx) => (
                            <button
                              key={p.name}
                              onClick={() => setActivePromptIdx(idx)}
                              className={`rounded px-2.5 py-1 font-mono text-xs ${
                                activePromptIdx === idx ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-700'
                              }`}
                            >
                              {p.name}
                            </button>
                          ))}
                        </div>
                        <textarea
                          value={activePromptContent}
                          onChange={(e) => {
                            const next = [...draftPrompts]
                            if (next[activePromptIdx]) {
                              next[activePromptIdx] = { ...next[activePromptIdx], content: e.target.value }
                              setDraftPrompts(next)
                            }
                          }}
                          className="flex-1 resize-none rounded-lg border border-zinc-300 bg-zinc-50 p-3 font-mono text-xs leading-relaxed text-zinc-900 focus:border-zinc-900 focus:outline-none"
                        />
                      </div>
                    )}

                    {editorTab === 'contract' && (
                      <div className="flex flex-1 flex-col overflow-hidden p-4">
                        <div className="mb-2 flex items-center gap-2">
                          {draftContracts.length === 0 && (
                            <span className="text-xs text-zinc-400">当前方案暂无 contracts/*.json</span>
                          )}
                          {draftContracts.map((c, idx) => (
                            <button
                              key={c.name}
                              onClick={() => setActiveContractIdx(idx)}
                              className={`rounded px-2.5 py-1 font-mono text-xs ${
                                activeContractIdx === idx ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-700'
                              }`}
                            >
                              {c.name}
                            </button>
                          ))}
                        </div>
                        {draftContracts[activeContractIdx] && (
                          <textarea
                            value={draftContracts[activeContractIdx].content}
                            onChange={(e) => {
                              const next = [...draftContracts]
                              next[activeContractIdx] = { ...next[activeContractIdx], content: e.target.value }
                              setDraftContracts(next)
                            }}
                            className="flex-1 resize-none rounded-lg border border-zinc-300 bg-zinc-50 p-3 font-mono text-xs leading-relaxed text-zinc-900 focus:border-zinc-900 focus:outline-none"
                          />
                        )}
                      </div>
                    )}

                    {editorTab === 'solution' && (
                      <div className="flex flex-1 flex-col overflow-hidden p-4">
                        <textarea
                          value={draftSolutionJSON}
                          onChange={(e) => setDraftSolutionJSON(e.target.value)}
                          className="flex-1 resize-none rounded-lg border border-zinc-300 bg-zinc-50 p-3 font-mono text-xs leading-relaxed text-zinc-900 focus:border-zinc-900 focus:outline-none"
                        />
                      </div>
                    )}
                  </div>

                  {/* Right: Live Compiler & Variable Binding */}
                  <div className="flex flex-col bg-zinc-50 overflow-y-auto p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-600">
                        实时变量绑定与编译预览
                      </h3>
                      <span className="inline-flex items-center gap-1 text-[11px] text-zinc-500">
                        <Play className="h-3 w-3" /> 自动编译
                      </span>
                    </div>

                    {/* Variables from Contract or Detected Placeholders */}
                    <div className="rounded-xl border border-zinc-200 bg-white p-4 space-y-3">
                      <div className="text-xs font-medium text-zinc-800">输入变量</div>
                      {Array.from(
                        new Set([
                          ...contractInputs.map((i) => i.name),
                          ...(compileResult?.placeholders || []),
                        ]),
                      ).map((varName) => {
                        const meta = contractInputs.find((i) => i.name === varName)
                        return (
                          <div key={varName}>
                            <div className="mb-1 flex items-center justify-between text-[11px]">
                              <span className="font-mono font-medium text-zinc-800">
                                {varName}
                                {meta?.required && <span className="ml-1 text-red-500">*</span>}
                              </span>
                              <span className="text-zinc-400">{meta?.labels?.['zh-CN'] || ''}</span>
                            </div>
                            <input
                              value={compileVars[varName] || ''}
                              onChange={(e) => setCompileVars({ ...compileVars, [varName]: e.target.value })}
                              placeholder={meta?.examples?.[0] || `输入 ${varName}`}
                              className="w-full rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs focus:border-zinc-900 focus:outline-none"
                            />
                          </div>
                        )
                      })}
                    </div>

                    {/* Rendered Output */}
                    <div className="rounded-xl border border-zinc-200 bg-white p-4 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-zinc-800">编译结果预览</span>
                        {compileResult && compileResult.missing.length > 0 && (
                          <span className="rounded bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800">
                            未绑定: {compileResult.missing.join(', ')}
                          </span>
                        )}
                      </div>
                      <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-lg bg-zinc-900 p-3.5 font-mono text-xs leading-relaxed text-zinc-100">
                        {compileResult?.rendered || activePromptContent}
                      </pre>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 3: PROJECTS & SYNC */}
        {tab === 'projects' && (
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-lg font-semibold text-zinc-900">模板项目与远端同步管理</h1>
                <p className="text-xs text-zinc-500">管理本地模板项目脚手架、Git/s101 远端对齐以及工具链依赖检查。</p>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => activeProjectId && loadHealthAndSolutions(activeProjectId, true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> 探测远端 s101 状态
                </button>
                <button
                  onClick={() => setShowNewProject(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800"
                >
                  <Plus className="h-3.5 w-3.5" /> 新建模板项目
                </button>
              </div>
            </div>

            {/* Active Project Sync Panel */}
            {activeProject && (
              <div className="rounded-xl border border-zinc-200 bg-white p-5 space-y-4">
                <div className="flex items-start justify-between">
                  <div>
                    <h2 className="text-sm font-semibold text-zinc-900">{activeProject.name}</h2>
                    <div className="mt-1 font-mono text-xs text-zinc-500">本地仓库: {activeProject.repo_path}</div>
                    {activeProject.remote_host && (
                      <div className="mt-0.5 font-mono text-xs text-zinc-500">
                        远端对齐: {activeProject.remote_host}:{activeProject.remote_path}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      disabled={!!busyAction}
                      onClick={() => runAction('Git Pull', () => api.syncProject(activeProject.id, 'pull'), true)}
                      className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                    >
                      拉取 Origin (Pull)
                    </button>
                    <button
                      disabled={!!busyAction}
                      onClick={() => runAction('Git Push', () => api.syncProject(activeProject.id, 'push'), true)}
                      className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                    >
                      推送 Origin (Push)
                    </button>
                    {activeProject.remote_host && (
                      <button
                        disabled={!!busyAction}
                        onClick={() =>
                          runAction('双向同步 s101', () => api.syncProject(activeProject.id, 'sync-remote'), true)
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800"
                      >
                        <Server className="h-3.5 w-3.5" /> 推送并同步 s101
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Registered Projects List */}
            <div className="rounded-xl border border-zinc-200 bg-white p-5">
              <h3 className="mb-3 text-sm font-semibold text-zinc-900">已注册模板项目 ({projects.length})</h3>
              <div className="divide-y divide-zinc-100">
                {projects.map((p) => (
                  <div key={p.id} className="flex items-center justify-between py-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-zinc-900">{p.name}</span>
                        <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] text-zinc-600">{p.id}</span>
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-zinc-500">{p.repo_path}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setActiveProjectId(p.id)}
                        className="rounded-lg border border-zinc-300 px-2.5 py-1 text-xs text-zinc-700 hover:bg-zinc-50"
                      >
                        {p.id === activeProjectId ? '当前选中' : '切换'}
                      </button>
                      {projects.length > 1 && (
                        <button
                          onClick={async () => {
                            await api.deleteProject(p.id)
                            loadProjects()
                          }}
                          className="rounded p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Dependencies */}
            <div className="rounded-xl border border-zinc-200 bg-white p-5">
              <h3 className="mb-3 text-sm font-semibold text-zinc-900">本地工具链依赖检查</h3>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {deps.map((d) => (
                  <div key={d.name} className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-semibold text-zinc-900">{d.name}</span>
                      <span className={d.found ? 'text-emerald-700' : 'text-red-600'}>
                        {d.found ? '可用' : '缺失'}
                      </span>
                    </div>
                    <div className="mt-1 truncate font-mono text-[10px] text-zinc-500">{d.path || '-'}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Command Output */}
            {cmdLog && (
              <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-4 text-xs text-zinc-100">
                <div className="mb-2 flex items-center gap-2 font-mono text-[11px] text-zinc-400">
                  <Terminal className="h-3.5 w-3.5" />
                  {cmdLog.command} (exit {cmdLog.exit_code})
                </div>
                <pre className="max-h-60 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-zinc-200">
                  {cmdLog.stdout || cmdLog.stderr || '(no output)'}
                </pre>
              </div>
            )}
          </div>
        )}
      </main>

      {showNewProject && (
        <NewProjectModal
          onClose={() => setShowNewProject(false)}
          onCreated={(proj) => {
            setShowNewProject(false)
            loadProjects().then(() => setActiveProjectId(proj.id))
            notify('ok', `已创建项目 ${proj.name}`)
          }}
        />
      )}

      {showNewSolution && activeProjectId && (
        <NewSolutionModal
          projectId={activeProjectId}
          onClose={() => setShowNewSolution(false)}
          onCreated={(detail) => {
            setShowNewSolution(false)
            loadHealthAndSolutions(activeProjectId, false)
            hydrateDesigner(detail)
            setTab('designer')
            notify('ok', `已创建模板 ${detail.summary.id}`)
          }}
        />
      )}
    </div>
  )
}
