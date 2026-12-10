import { useState } from 'react'
import { Check, Download, History, ListChecks, Loader2, Pilcrow, Plus, Save } from 'lucide-react'
import type { TranslationDTO, TranslationLocale } from '../../api/endpoints/translate'
import type { CreatorProjectDTO, ProjectStage } from '../../api/types.gen'
import { BilingualBar, type BilingualViewMode } from '../../components/translation/BilingualBar'
import { Button } from '../../components/ui/Button'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'
import { useMdBuildT } from '../../i18n/mdBuildCopy'
import { BuildMoreMenuButton, LinkedAssetsPopoverButton } from './BuildHeaderPopovers'
import { BuildProjectSwitcher } from './BuildProjectSwitcher'

export type BuildEditorMode = 'live' | 'split' | 'edit' | 'preview'

const STAGES: readonly ProjectStage[] = ['idea', 'building', 'realized', 'monetized']

export interface ProjectEditorHeaderProps {
  project: CreatorProjectDTO
  projects: CreatorProjectDTO[]
  switcherOpen: boolean
  onSwitcherOpenChange: (next: boolean) => void
  creating: boolean
  onCreatingChange: (next: boolean) => void
  onSelectProject: (projectId: string) => void
  onCreateProject: (title: string, summary: string) => Promise<void>
  onOpenQuickCreate: () => void
  title: string
  onTitleChange: (next: string) => void
  summary: string
  onSummaryChange: (next: string) => void
  saveState: 'saving' | 'dirty' | 'saved'
  dirty: boolean
  saving: boolean
  readOnly: boolean
  syncingTasks: boolean
  runningSkill: boolean
  onChangeStage: (stage: ProjectStage) => void
  onSave: () => void
  onSyncTasks: () => void
  onExportMarkdown: () => void
  onRunBlueprintSkill: () => void
  onPromoteMonetize: () => void
  onDelete: () => void
  bilingualView: BilingualViewMode
  onChangeBilingualView: (view: BilingualViewMode) => void
  translations: TranslationDTO[]
  bilingualTarget: TranslationLocale
  editorMode: BuildEditorMode
  onChangeEditorMode: (mode: BuildEditorMode) => void
  formatBarOpen: boolean
  onToggleFormatBar: () => void
  onInsertAssetRef: (assetId: string, title?: string) => void
  onOpenHistory: () => void
  onUpdated: () => void
}

export function ProjectEditorHeader(props: ProjectEditorHeaderProps) {
  const {
    project,
    projects,
    switcherOpen,
    onSwitcherOpenChange,
    creating,
    onCreatingChange,
    onSelectProject,
    onCreateProject,
    onOpenQuickCreate,
    title,
    onTitleChange,
    summary,
    onSummaryChange,
    saveState,
    dirty,
    saving,
    readOnly,
    syncingTasks,
    runningSkill,
    onChangeStage,
    onSave,
    onSyncTasks,
    onExportMarkdown,
    onRunBlueprintSkill,
    onPromoteMonetize,
    onDelete,
    bilingualView,
    onChangeBilingualView,
    translations,
    bilingualTarget,
    editorMode,
    onChangeEditorMode,
    formatBarOpen,
    onToggleFormatBar,
    onInsertAssetRef,
    onOpenHistory,
    onUpdated,
  } = props

  const { t } = useI18n()
  const { ct } = useCraftT()
  const { mbt } = useMdBuildT()
  const [summaryOpen, setSummaryOpen] = useState(false)

  const saveLabel =
    saveState === 'saving'
      ? ct('build.statusSaving')
      : saveState === 'dirty'
        ? ct('build.statusUnsaved')
        : ct('build.statusSaved')
  const saveBadgeClass =
    saveState === 'dirty'
      ? 'border-[var(--star-border)] bg-[var(--star-bg)] text-[var(--star)]'
      : 'border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-2)]'

  return (
    <header className="shrink-0 border-b border-[var(--line)] bg-[var(--bg-canvas)]">
      {/* Row 1: Switcher + Inline Editable Title + Stage + Save Dot + Compact Actions */}
      <div
        data-testid="build-header-row-1"
        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 md:px-5"
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <BuildProjectSwitcher
            projects={projects}
            activeId={project.id}
            readOnly={readOnly}
            open={switcherOpen}
            onOpenChange={(next) => {
              onSwitcherOpenChange(next)
              if (!next) onCreatingChange(false)
            }}
            creating={creating}
            onCreatingChange={onCreatingChange}
            onSelectProject={onSelectProject}
            onCreateProject={onCreateProject}
          />
          <input
            aria-label={t('build.projectTitlePlaceholder')}
            data-testid="build-project-title-input"
            value={title}
            disabled={readOnly}
            onChange={(e) => onTitleChange(e.target.value)}
            placeholder={t('build.projectTitlePlaceholder')}
            className="min-w-0 flex-1 truncate rounded-[7px] bg-transparent px-1.5 py-1 text-[15px] font-semibold tracking-tight text-[var(--ink)] placeholder:text-[var(--ink-3)] hover:bg-[var(--bg-hover)]/60 focus:bg-[var(--bg-surface)] focus:outline-none"
          />
        </div>

        <div className="flex max-w-full min-w-0 flex-wrap items-center gap-1.5">
          <SegmentedPill
            size="xs"
            value={project.stage}
            onChange={onChangeStage}
            options={STAGES.map((st) => ({
              value: st,
              label: t(`stage.${st}` as const),
              disabled: readOnly,
              testId: `build-stage-${st}`,
            }))}
            ariaLabel={t('build.title')}
          />

          <span
            data-testid="build-save-status"
            data-state={saveState}
            className={`inline-flex h-6 items-center gap-1 rounded-full border px-2 text-[11px] font-medium ${saveBadgeClass}`}
          >
            {saveState === 'saving' ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : saveState === 'dirty' ? (
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--star)]" />
            ) : (
              <Check className="h-3 w-3 text-[var(--ok)]" />
            )}
            <span>{saveLabel}</span>
          </span>

          {!readOnly && (
            <Button
              size="xs"
              variant="secondary"
              data-testid="build-sync-tasks"
              disabled={syncingTasks}
              onClick={onSyncTasks}
            >
              {syncingTasks ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <ListChecks className="h-3 w-3" />
              )}
              <span>{syncingTasks ? mbt('build.syncingTasks') : mbt('build.syncTasks')}</span>
            </Button>
          )}

          <Button
            size="xs"
            variant="secondary"
            data-testid="build-export-md"
            title={ct('build.exportMd')}
            onClick={onExportMarkdown}
          >
            <Download className="h-3 w-3" />
            <span className="hidden xl:inline">{ct('build.exportMd')}</span>
          </Button>

          {!readOnly && (
            <>
              <Button
                size="xs"
                variant="primary"
                data-testid="build-save-btn"
                disabled={!dirty || saving}
                onClick={onSave}
              >
                <Save className="h-3 w-3" />
                <span>{saving ? t('common.saving') : t('common.save')}</span>
              </Button>
              <Button
                size="xs"
                variant="secondary"
                data-testid="build-header-new-project"
                onClick={onOpenQuickCreate}
              >
                <Plus className="h-3 w-3" />
                <span className="hidden 2xl:inline">{t('build.newProject')}</span>
              </Button>
            </>
          )}

          <BuildMoreMenuButton
            stage={project.stage}
            readOnly={readOnly}
            runningSkill={runningSkill}
            summaryOpen={summaryOpen}
            onToggleSummary={() => setSummaryOpen((v) => !v)}
            onRunBlueprintSkill={onRunBlueprintSkill}
            onPromoteMonetize={onPromoteMonetize}
            onDelete={onDelete}
          />
        </div>
      </div>

      {summaryOpen && (
        <div className="border-t border-[var(--line)] bg-[var(--bg-rail)]/35 px-5 py-1.5">
          <input
            aria-label={t('build.projectSummaryPlaceholder')}
            value={summary}
            disabled={readOnly}
            onChange={(e) => onSummaryChange(e.target.value)}
            placeholder={t('build.projectSummaryPlaceholder')}
            className="w-full bg-transparent text-xs text-[var(--ink-2)] placeholder:text-[var(--ink-3)] focus:outline-none"
          />
        </div>
      )}

      {/* Row 2: Bilingual Bar + Collapsible Linked Assets Popover Pill + 4-Mode Switcher & Format Toggle */}
      <div
        data-testid="build-header-row-2"
        className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] bg-[var(--bg-surface)]/55 px-5 py-1.5 text-[11px]"
      >
        <BilingualBar
          entityType="project"
          entityId={project.id}
          activeView={bilingualView}
          onChangeView={onChangeBilingualView}
          translations={translations}
          bilingualTarget={bilingualTarget}
          readOnly={readOnly}
          allowBilingualSplit
        />

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="xs"
            variant="ghost"
            data-testid="build-history-btn"
            title={t('revisions.openTitle')}
            onClick={onOpenHistory}
          >
            <History className="h-3 w-3" />
            <span>{t('revisions.open')}</span>
          </Button>

          <LinkedAssetsPopoverButton
            project={project}
            readOnly={readOnly}
            onInsertAssetRef={onInsertAssetRef}
            onUpdated={onUpdated}
          />

          <SegmentedPill
            size="xs"
            value={editorMode}
            onChange={onChangeEditorMode}
            options={[
              { value: 'live', label: mbt('mode.live'), testId: 'build-mode-live' },
              { value: 'split', label: mbt('mode.split'), testId: 'build-mode-split' },
              { value: 'edit', label: mbt('mode.source'), testId: 'build-mode-edit' },
              { value: 'preview', label: mbt('mode.preview'), testId: 'build-mode-preview' },
            ]}
            ariaLabel={t('build.blueprint')}
          />

          {!readOnly && editorMode !== 'preview' && bilingualView === 'original' && (
            <button
              type="button"
              data-testid="build-format-bar-toggle"
              aria-pressed={formatBarOpen}
              onClick={onToggleFormatBar}
              className={`inline-flex h-6 items-center gap-1 rounded-[7px] border px-2 text-[11px] font-medium transition-colors cursor-pointer ${
                formatBarOpen
                  ? 'border-[var(--line-strong)] bg-[var(--bg-surface)] text-[var(--ink)] shadow-2xs'
                  : 'border-[var(--line)] bg-transparent text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
              }`}
            >
              <Pilcrow className="h-3 w-3" />
              <span>{mbt('build.formatBarToggle')}</span>
            </button>
          )}
        </div>
      </div>
    </header>
  )
}
