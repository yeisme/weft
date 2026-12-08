import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router-dom'
import { Plus } from 'lucide-react'
import {
  createProject,
  deleteProject,
  getProject,
  listProjects,
} from '../../api/endpoints/projects'
import type { ProjectStage } from '../../api/types.gen'
import { buildBuildUrl } from '../../app/router'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { ProjectEditor } from './ProjectEditor'

export function BuildPage() {
  const { locale, t } = useI18n()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { id: routeProjectId } = useParams()
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)

  const [stageFilter, setStageFilter] = useState<'all' | ProjectStage>('all')
  const [creating, setCreating] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [newSummary, setNewSummary] = useState('')

  const projectsQuery = useQuery({
    queryKey: queryKeys.projectsAll,
    queryFn: ({ signal }) => listProjects(undefined, signal),
  })

  const projects = useMemo(() => projectsQuery.data?.items ?? [], [projectsQuery.data?.items])
  const filtered = useMemo(
    () => (stageFilter === 'all' ? projects : projects.filter((p) => p.stage === stageFilter)),
    [projects, stageFilter],
  )

  const activeId = routeProjectId || filtered[0]?.id || projects[0]?.id

  const detailQuery = useQuery({
    queryKey: queryKeys.project(activeId ?? ''),
    queryFn: ({ signal }) => getProject(activeId!, signal),
    enabled: Boolean(activeId),
  })

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.projectsAll })
    if (activeId) void qc.invalidateQueries({ queryKey: queryKeys.project(activeId) })
    void qc.invalidateQueries({ queryKey: queryKeys.insights })
  }

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newTitle.trim()) return
    const cleanTitle = newTitle.trim()
    const starterDoc =
      locale === 'zh-CN'
        ? `# ${cleanTitle}\n\n## 目标\n- [ ] 明确作品交付范围\n\n## 交付清单\n- [ ] 整理核心素材并打包\n`
        : `# ${cleanTitle}\n\n## Goals\n- [ ] Define core deliverables\n\n## Deliverables\n- [ ] Package curated assets\n`
    try {
      const created = await createProject({
        title: cleanTitle,
        summary: newSummary.trim(),
        stage: 'building',
        markdown_doc: starterDoc,
      })
      setNewTitle('')
      setNewSummary('')
      setCreating(false)
      invalidate()
      navigate(buildBuildUrl(created.id))
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await deleteProject(id)
      invalidate()
      navigate('/build')
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  return (
    <div data-testid="build-page" className="flex h-full min-h-0 bg-[var(--bg-canvas)]">
      {/* Left Project List (252px flush hairline rail) */}
      <aside className="flex h-full w-[252px] shrink-0 flex-col border-r border-[var(--line)] bg-[var(--bg-rail)]/55">
        <div className="flex items-center justify-between border-b border-[var(--line)] px-3 py-2.5">
          <span className="text-xs font-semibold text-[var(--ink)]">{t('build.title')}</span>
          {!daemonReadonly && (
            <Button size="xs" variant="primary" onClick={() => setCreating((v) => !v)}>
              <Plus className="h-3 w-3" />
              <span>{t('build.newProject')}</span>
            </Button>
          )}
        </div>

        {/* Stage Filter */}
        <div className="flex items-center gap-0.5 border-b border-[var(--line)] px-2 py-1.5 text-[10px]">
          {(['all', 'idea', 'building', 'realized', 'monetized'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStageFilter(st)}
              className={`rounded-[4px] px-1.5 py-0.5 cursor-pointer ${
                stageFilter === st
                  ? 'bg-[var(--bg-active)] font-medium text-[var(--ink)]'
                  : 'text-[var(--ink-3)] hover:text-[var(--ink)]'
              }`}
            >
              {st === 'all' ? t('common.all') : t(`stage.${st}` as const)}
            </button>
          ))}
        </div>

        {creating && (
          <form onSubmit={(e) => void handleCreate(e)} className="space-y-1.5 border-b border-[var(--line)] p-2.5">
            <input
              autoFocus
              required
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder={t('build.projectTitlePlaceholder')}
              className="h-7 w-full rounded-[5px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 text-xs focus:border-[var(--line-strong)] focus:outline-none"
            />
            <input
              value={newSummary}
              onChange={(e) => setNewSummary(e.target.value)}
              placeholder={t('build.projectSummaryPlaceholder')}
              className="h-7 w-full rounded-[5px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 text-[11px] focus:border-[var(--line-strong)] focus:outline-none"
            />
            <div className="flex justify-end gap-1">
              <Button size="xs" variant="ghost" onClick={() => setCreating(false)}>
                {t('common.cancel')}
              </Button>
              <Button size="xs" type="submit" variant="primary">
                {t('common.create')}
              </Button>
            </div>
          </form>
        )}

        <div className="min-h-0 flex-1 divide-y divide-[var(--line)] overflow-y-auto">
          {filtered.length === 0 ? (
            <div className="p-4 text-xs leading-relaxed text-[var(--ink-3)]">
              {t('build.emptyList')}
            </div>
          ) : (
            filtered.map((prj) => (
              <button
                key={prj.id}
                type="button"
                onClick={() => navigate(buildBuildUrl(prj.id))}
                className={`block w-full px-3 py-2.5 text-left transition-colors cursor-pointer ${
                  prj.id === activeId ? 'bg-[var(--bg-active)]' : 'hover:bg-[var(--bg-hover)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-medium text-[var(--ink)]">{prj.title}</span>
                  <span className="shrink-0 text-[10px] text-[var(--ink-3)]">
                    {t(`stage.${prj.stage}` as const)}
                  </span>
                </div>
                {prj.summary && (
                  <p className="mt-0.5 line-clamp-2 text-[11px] text-[var(--ink-2)]">{prj.summary}</p>
                )}
              </button>
            ))
          )}
        </div>
      </aside>

      {/* Main Editor Area */}
      <div className="min-h-0 min-w-0 flex-1">
        {detailQuery.data ? (
          <ProjectEditor
            key={`${detailQuery.data.id}-${detailQuery.data.revision}`}
            project={detailQuery.data}
            readOnly={daemonReadonly}
            onUpdated={invalidate}
            onDelete={() => void handleDelete(detailQuery.data.id)}
          />
        ) : (
          <div className="flex h-full items-center justify-center p-6 text-xs text-[var(--ink-3)]">
            {t('build.selectProject')}
          </div>
        )}
      </div>
    </div>
  )
}
