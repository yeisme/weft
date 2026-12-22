import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { FolderPlus, Plus } from 'lucide-react'
import {
  createProject,
  deleteProject,
  getProject,
  listProjects,
} from '../../api/endpoints/projects'
import { buildBuildUrl } from '../../app/router'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { PageFrame } from '../../components/ui/PageFrame'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { BuildProjectSwitcher } from './BuildProjectSwitcher'
import { ProjectEditor } from './ProjectEditor'

export function BuildPage() {
  const { locale, t } = useI18n()
  const { ct } = useCraftT()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { id: routeProjectId } = useParams()
  const [searchParams] = useSearchParams()
  const queryProjectId = searchParams.get('project')?.trim() || undefined
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)

  const [switcherOpen, setSwitcherOpen] = useState(false)
  const [creating, setCreating] = useState(false)

  const projectsQuery = useQuery({
    queryKey: queryKeys.projectsAll,
    queryFn: ({ signal }) => listProjects(undefined, signal),
  })

  const projects = useMemo(() => projectsQuery.data?.items ?? [], [projectsQuery.data?.items])
  const activeId = routeProjectId || queryProjectId || projects[0]?.id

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

  const handleCreateProject = async (cleanTitle: string, cleanSummary: string) => {
    const starterDoc =
      locale === 'zh-CN'
        ? `# ${cleanTitle}\n\n## 目标\n- [ ] 明确作品交付范围\n\n## 交付清单\n- [ ] 整理核心素材并打包\n`
        : `# ${cleanTitle}\n\n## Goals\n- [ ] Define core deliverables\n\n## Deliverables\n- [ ] Package curated assets\n`
    try {
      const created = await createProject({
        title: cleanTitle,
        summary: cleanSummary,
        stage: 'building',
        markdown_doc: starterDoc,
      })
      invalidate()
      navigate(buildBuildUrl(created.id))
    } catch (err) {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
      throw err
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await deleteProject(id)
      invalidate()
      navigate('/build')
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  const openQuickCreate = () => {
    setSwitcherOpen(true)
    setCreating(true)
  }

  if (detailQuery.data) {
    return (
      <div
        data-testid="build-page"
        className="weft-reveal-body flex h-full min-h-0 flex-col bg-[var(--bg-canvas)] text-[var(--ink)]"
      >
        <ProjectEditor
          key={detailQuery.data.id}
          project={detailQuery.data}
          projects={projects}
          readOnly={daemonReadonly}
          switcherOpen={switcherOpen}
          onSwitcherOpenChange={setSwitcherOpen}
          creating={creating}
          onCreatingChange={setCreating}
          onSelectProject={(projectId) => navigate(buildBuildUrl(projectId))}
          onCreateProject={handleCreateProject}
          onOpenQuickCreate={openQuickCreate}
          onUpdated={invalidate}
          onDelete={() => void handleDelete(detailQuery.data.id)}
        />
      </div>
    )
  }

  if (projectsQuery.isError || detailQuery.isError) {
    const retry = () => {
      if (projectsQuery.isError) void projectsQuery.refetch()
      if (detailQuery.isError) void detailQuery.refetch()
    }
    return (
      <PageFrame
        testId="build-page"
        noPadding
        scrollBody={false}
        bottomClearance={false}
        title={t('build.title')}
        subtitle={ct('build.subtitle')}
      >
        <EmptyState
          variant="error"
          testId="build-query-error"
          title={t('build.dataUnavailable')}
          action={{ label: t('build.retryData'), onClick: retry }}
          className="h-full"
        />
      </PageFrame>
    )
  }

  return (
    <PageFrame
      testId="build-page"
      noPadding
      scrollBody={false}
      bottomClearance={false}
      title={t('build.title')}
      subtitle={ct('build.subtitle')}
      leading={
        <BuildProjectSwitcher
          projects={projects}
          activeId={activeId}
          readOnly={daemonReadonly}
          open={switcherOpen}
          onOpenChange={(next) => {
            setSwitcherOpen(next)
            if (!next) setCreating(false)
          }}
          creating={creating}
          onCreatingChange={setCreating}
          onSelectProject={(projectId) => navigate(buildBuildUrl(projectId))}
          onCreateProject={handleCreateProject}
        />
      }
      actions={
        !daemonReadonly ? (
          <Button
            size="sm"
            variant="primary"
            data-testid="build-header-new-project"
            onClick={openQuickCreate}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('build.newProject')}</span>
          </Button>
        ) : undefined
      }
    >
      <div className="flex h-full flex-col items-center justify-center gap-3 p-8 pb-24 text-center">
        <div className="flex h-11 w-11 items-center justify-center rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-3)] weft-card">
          <FolderPlus className="h-5 w-5" />
        </div>
        <p className="max-w-sm text-xs leading-relaxed text-[var(--ink-2)]">
          {projects.length === 0 ? t('build.emptyList') : t('build.selectProject')}
        </p>
        {!daemonReadonly && (
          <Button size="sm" variant="primary" onClick={openQuickCreate}>
            <Plus className="h-3.5 w-3.5" />
            <span>{t('build.newProject')}</span>
          </Button>
        )}
      </div>
    </PageFrame>
  )
}
