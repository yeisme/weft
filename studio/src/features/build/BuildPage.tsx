import { useEffect, useMemo } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  createProject,
  deleteProject,
  getProject,
  listProjects,
} from '../../api/endpoints/projects'
import { buildBuildUrl } from '../../app/router'
import { DocsIcon } from '../../components/icons/places'
import { Question } from '../../components/page/Question'
import { AsyncState } from '../../components/ui/AsyncState'
import { EmptyState } from '../../components/ui/EmptyState'
import { PageFrame } from '../../components/ui/PageFrame'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { closeDocSheets, useDocSheets } from './docSheets'
import { NewDocumentModal } from './NewDocumentModal'
import { ProjectEditor } from './ProjectEditor'

export function BuildPage() {
  const { locale, t } = useI18n()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { id: routeProjectId } = useParams()
  const [searchParams] = useSearchParams()
  const queryProjectId = searchParams.get('project')?.trim() || undefined
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)

  const { making, deleting } = useDocSheets()
  useEffect(() => closeDocSheets, [])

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

  const handleCreateProject = async (cleanTitle: string, cleanSummary: string,markdown?:string) => {
    const starterDoc =
      locale === 'zh-CN'
        ? `# ${cleanTitle}\n\n## 目标\n- [ ] 明确作品交付范围\n\n## 交付清单\n- [ ] 整理核心素材并打包\n`
        : `# ${cleanTitle}\n\n## Goals\n- [ ] Define core deliverables\n\n## Deliverables\n- [ ] Package curated assets\n`
    try {
      const created = await createProject({
        title: cleanTitle,
        summary: cleanSummary,
        stage: 'building',
        markdown_doc: markdown??starterDoc,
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
      if (id === activeId) navigate('/build')
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  const make = () => useDocSheets.setState({ making: true })
  const zh = locale === 'zh-CN'
  const sheets = (
    <>
      {making && !daemonReadonly && <NewDocumentModal onClose={() => useDocSheets.setState({ making: false })} onCreate={async (title, summary,markdown) => { await handleCreateProject(title, summary,markdown); useDocSheets.setState({ making: false }) }} />}
      {deleting && (
        <Question testId="build-delete" title={zh ? `删除「${deleting.title}」？` : `Delete “${deleting.title}”?`} yes={t('common.delete')} onNo={() => useDocSheets.setState({ deleting: null })}
          body={zh ? '文档和它的历史版本都会删掉，不能撤销。里面引用的素材会留下。' : 'The document and its earlier versions are deleted. This cannot be undone. The assets it uses stay.'}
          onYes={() => { const { id } = deleting; useDocSheets.setState({ deleting: null }); void handleDelete(id) }} />
      )}
    </>
  )

  if (detailQuery.data) {
    return (
      <div
        data-testid="build-page"
        className="flex h-full min-h-0 flex-col bg-[var(--bg-canvas)] text-[var(--ink)]"
      >
        <ProjectEditor
          key={detailQuery.data.id}
          project={detailQuery.data}
          projects={projects}
          readOnly={daemonReadonly}
          onSelectProject={(projectId) => navigate(buildBuildUrl(projectId))}
          onNew={daemonReadonly ? undefined : make}
          onUpdated={invalidate}
          onDelete={() => useDocSheets.setState({ deleting: detailQuery.data })}
        />
        {sheets}
      </div>
    )
  }

  if (projectsQuery.isError || detailQuery.isError) {
    const retry = () => {
      if (projectsQuery.isError) void projectsQuery.refetch()
      if (detailQuery.isError) void detailQuery.refetch()
    }
    return (
      <PageFrame testId="build-page" title={t('build.title')}>
        <EmptyState variant="error" testId="build-query-error" title={t('build.dataUnavailable')} action={{ label: t('build.retryData'), onClick: retry }} />
      </PageFrame>
    )
  }

  return (
    <PageFrame testId="build-page" title={t('build.title')} main={daemonReadonly ? undefined : { label: t('build.newProject'), onClick: make, testId: 'build-header-new-project' }}>
      <AsyncState isLoading={projectsQuery.isPending || Boolean(activeId)}>
        <EmptyState variant="region" testId="build-empty" icon={<DocsIcon size={30} />} title={t('build.emptyList')} body={t('build.emptyBody')} action={daemonReadonly ? undefined : { label: t('build.newProject'), onClick: make }} />
      </AsyncState>
      {sheets}
    </PageFrame>
  )
}
