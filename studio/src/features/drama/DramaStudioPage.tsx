import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useOutletContext, useSearchParams } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import {
  createDramaStageItem,
  deleteDramaStageItem,
  exportDramaPackBlob,
  getDramaProject,
  listDramaProjects,
  patchDramaStageItem,
  seedDemoDramaProject,
} from '../../api/endpoints/drama'
import type {
  DramaItemStatus,
  DramaStage,
  DramaStageItemDTO,
  RepoDTO,
  UpdateDramaStageItemRequest,
} from '../../api/types.gen'
import { parseDramaUrlParams } from '../../app/router'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { DRAMA_STAGES, getStageSpec } from './dramaConstants'
import { DramaEmptyState, DramaStageEmptyCard } from './DramaEmptyState'
import { DramaItemComposer } from './DramaItemComposer'
import { DramaProjectBar } from './DramaProjectBar'
import { DramaStageList } from './DramaStageList'
import { DramaStageStepper } from './DramaStageStepper'
import { DramaTemplatePickerModal } from './DramaTemplatePickerModal'
import { MultiModelExportModal } from './MultiModelExportModal'
import { NewDramaProjectModal } from './NewDramaProjectModal'

interface ShellContext {
  activeRepoId?: string
  repos: RepoDTO[]
}

const VALID_STAGES = new Set<string>(DRAMA_STAGES.map((s) => s.id))

export function DramaStudioPage() {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
  const { activeRepoId } = useOutletContext<ShellContext>()
  const [searchParams, setSearchParams] = useSearchParams()
  const qc = useQueryClient()

  const pushToast = useUIStore((s) => s.pushToast)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const authLocked = useUIStore((s) => s.authLocked)
  const writeDisabled = daemonReadonly || authLocked

  const urlParams = useMemo(() => parseDramaUrlParams(searchParams), [searchParams])
  const activeStage: DramaStage =
    urlParams.stage && VALID_STAGES.has(urlParams.stage)
      ? (urlParams.stage as DramaStage)
      : 'story'

  const [projectModal, setProjectModal] = useState<'create' | 'edit' | null>(null)
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false)
  const [exportModalOpen, setExportModalOpen] = useState(Boolean(urlParams.exportModal))
  const [seedingDemo, setSeedingDemo] = useState(false)
  const [exportingPack, setExportingPack] = useState(false)
  const [savingItem, setSavingItem] = useState(false)

  useEffect(() => {
    let lastSeq = useUIStore.getState().studioActionSignal?.seq ?? 0
    return useUIStore.subscribe((state) => {
      const sig = state.studioActionSignal
      if (sig && sig.kind === 'drama-create' && sig.seq !== lastSeq) {
        lastSeq = sig.seq
        setProjectModal('create')
      }
    })
  }, [])

  const projectsQuery = useQuery({
    queryKey: queryKeys.dramaProjects,
    queryFn: ({ signal }) => listDramaProjects(signal),
  })

  const projects = useMemo(() => projectsQuery.data?.items ?? [], [projectsQuery.data?.items])
  const activeProjectId = useMemo(() => {
    if (urlParams.project && projects.some((p) => p.id === urlParams.project)) {
      return urlParams.project
    }
    return projects[0]?.id ?? ''
  }, [projects, urlParams.project])

  const detailQuery = useQuery({
    queryKey: queryKeys.dramaProject(activeProjectId),
    queryFn: ({ signal }) => getDramaProject(activeProjectId, signal),
    enabled: Boolean(activeProjectId),
  })

  const activeProject = detailQuery.data ?? projects.find((p) => p.id === activeProjectId) ?? null
  const allItems = useMemo(() => activeProject?.items ?? [], [activeProject?.items])
  const stageItems = useMemo(
    () =>
      allItems
        .filter((it) => it.stage === activeStage)
        .sort((a, b) => a.position - b.position),
    [activeStage, allItems],
  )

  const selectedItem = useMemo(() => {
    if (urlParams.item) {
      const exact = stageItems.find((it) => it.id === urlParams.item)
      if (exact) return exact
    }
    return stageItems[0] ?? null
  }, [stageItems, urlParams.item])

  const updateUrl = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams(searchParams)
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v)
      else next.delete(k)
    }
    setSearchParams(next, { replace: true })
  }

  const invalidateDrama = (projectId?: string) => {
    void qc.invalidateQueries({ queryKey: queryKeys.dramaProjects })
    if (projectId) void qc.invalidateQueries({ queryKey: queryKeys.dramaProject(projectId) })
    void qc.invalidateQueries({ queryKey: queryKeys.overviewAnalytics(activeRepoId) })
  }

  const handleSeedDemo = async () => {
    if (writeDisabled || seedingDemo) return
    setSeedingDemo(true)
    try {
      const res = await seedDemoDramaProject()
      invalidateDrama(res.project.id)
      updateUrl({ project: res.project.id, stage: 'story', item: undefined })
      pushToast({
        tone: 'success',
        title: t('drama.seededDemoToast'),
        description: res.project.title,
      })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setSeedingDemo(false)
    }
  }

  const handleExportPack = async () => {
    if (!activeProject || writeDisabled || exportingPack) return
    setExportingPack(true)
    try {
      const { blob, filename } = await exportDramaPackBlob(activeProject.id, {
        name: activeProject.title,
      })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      pushToast({ tone: 'success', title: t('drama.packExportedToast'), description: filename })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setExportingPack(false)
    }
  }

  const handleAddTemplateItem = async (payload: {
    title: string
    icon: string
    solution_ref: string
    role: string
    locale: string
  }) => {
    if (!activeProject || writeDisabled) return
    try {
      const created = await createDramaStageItem(activeProject.id, {
        stage: activeStage,
        position: stageItems.length + 1,
        ...payload,
        status: 'draft',
      })
      invalidateDrama(activeProject.id)
      updateUrl({ item: created.id })
      pushToast({ tone: 'success', title: t('drama.itemCreatedToast'), description: created.title })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  const handleCreateCustomItem = async () => {
    if (!activeProject || writeDisabled) return
    const spec = getStageSpec(activeStage)
    try {
      const created = await createDramaStageItem(activeProject.id, {
        stage: activeStage,
        position: stageItems.length + 1,
        title: isZh
          ? `${spec.shortZh}卡 #${stageItems.length + 1}`
          : `${spec.shortEn} Card #${stageItems.length + 1}`,
        icon: spec.icon,
        status: 'draft',
      })
      invalidateDrama(activeProject.id)
      updateUrl({ item: created.id })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  const handleSaveItem = async (itemId: string, patch: UpdateDramaStageItemRequest) => {
    if (!activeProject || writeDisabled) return
    setSavingItem(true)
    try {
      await patchDramaStageItem(activeProject.id, itemId, patch)
      invalidateDrama(activeProject.id)
      pushToast({ tone: 'success', title: t('drama.itemSavedToast') })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setSavingItem(false)
    }
  }

  const handleQuickToggleStatus = async (item: DramaStageItemDTO, nextStatus: DramaItemStatus) => {
    if (!activeProject || writeDisabled) return
    try {
      await patchDramaStageItem(activeProject.id, item.id, { status: nextStatus })
      invalidateDrama(activeProject.id)
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  const handleDeleteItem = async (item: DramaStageItemDTO) => {
    if (!activeProject || writeDisabled) return
    try {
      await deleteDramaStageItem(activeProject.id, item.id)
      invalidateDrama(activeProject.id)
      if (selectedItem?.id === item.id) updateUrl({ item: undefined })
      pushToast({ tone: 'info', title: t('drama.itemDeletedToast') })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  if (projectsQuery.isLoading) {
    return (
      <div className="flex h-full items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span>{t('drama.loading')}</span>
      </div>
    )
  }

  if (!activeProject) {
    return (
      <>
        <DramaEmptyState
          seedingDemo={seedingDemo}
          writeDisabled={writeDisabled}
          onSeedDemo={() => void handleSeedDemo()}
          onCreateBlank={() => setProjectModal('create')}
        />
        <NewDramaProjectModal
          open={projectModal === 'create'}
          mode="create"
          activeRepoId={activeRepoId}
          onClose={() => setProjectModal(null)}
          onSaved={(created) => {
            setProjectModal(null)
            invalidateDrama(created.id)
            updateUrl({ project: created.id, stage: 'story' })
          }}
        />
      </>
    )
  }

  return (
    <div data-testid="drama-studio-page" className="flex h-full flex-col overflow-hidden bg-[var(--bg-canvas)]">
      <div className="mx-auto flex h-full w-full max-w-[1520px] flex-col gap-4 px-6 py-5">
        <DramaProjectBar
          projects={projects}
          activeProject={activeProject}
          exportingPack={exportingPack}
          writeDisabled={writeDisabled}
          onSelectProject={(pid) => updateUrl({ project: pid, item: undefined })}
          onOpenNewProject={() => setProjectModal('create')}
          onOpenEditProject={() => setProjectModal('edit')}
          onOpenMultiModelExport={() => setExportModalOpen(true)}
          onExportPack={() => void handleExportPack()}
        />

        <DramaStageStepper
          activeStage={activeStage}
          items={allItems}
          stageCounts={activeProject.stage_counts}
          onSelectStage={(stage) => updateUrl({ stage, item: undefined, visualLock: undefined })}
        />

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="flex min-h-0 flex-col lg:col-span-4">
            <DramaStageList
              stage={activeStage}
              items={stageItems}
              selectedItemId={selectedItem?.id}
              writeDisabled={writeDisabled}
              onSelectItem={(itemId) => updateUrl({ item: itemId })}
              onQuickToggleStatus={(it, next) => void handleQuickToggleStatus(it, next)}
              onDeleteItem={(it) => void handleDeleteItem(it)}
              onOpenTemplatePicker={() => setTemplatePickerOpen(true)}
              onCreateCustomItem={() => void handleCreateCustomItem()}
            />
          </div>

          <div className="flex min-h-0 flex-col lg:col-span-8">
            {selectedItem ? (
              <DramaItemComposer
                key={`${selectedItem.id}:${selectedItem.updated_at}:${urlParams.visualLock ? '1' : '0'}`}
                project={activeProject}
                item={selectedItem}
                initialVisualLock={Boolean(urlParams.visualLock)}
                writeDisabled={writeDisabled}
                saving={savingItem}
                onSaveItem={handleSaveItem}
              />
            ) : (
              <DramaStageEmptyCard
                stage={activeStage}
                writeDisabled={writeDisabled}
                onOpenTemplatePicker={() => setTemplatePickerOpen(true)}
                onCreateCustom={() => void handleCreateCustomItem()}
              />
            )}
          </div>
        </div>
      </div>

      <NewDramaProjectModal
        open={projectModal !== null}
        mode={projectModal === 'edit' ? 'edit' : 'create'}
        project={activeProject}
        activeRepoId={activeRepoId}
        onClose={() => setProjectModal(null)}
        onSaved={(saved) => {
          setProjectModal(null)
          invalidateDrama(saved.id)
          updateUrl({ project: saved.id })
        }}
        onDeleted={() => {
          setProjectModal(null)
          invalidateDrama()
          updateUrl({ project: undefined, item: undefined })
        }}
      />

      <DramaTemplatePickerModal
        open={templatePickerOpen}
        repoId={activeProject.repo_id || activeRepoId}
        stage={activeStage}
        onClose={() => setTemplatePickerOpen(false)}
        onPickTemplate={(payload) => void handleAddTemplateItem(payload)}
      />

      <MultiModelExportModal
        open={exportModalOpen}
        projectId={activeProject.id}
        projectTitle={activeProject.title}
        onClose={() => {
          setExportModalOpen(false)
          if (urlParams.exportModal) updateUrl({ export: undefined })
        }}
      />
    </div>
  )
}
