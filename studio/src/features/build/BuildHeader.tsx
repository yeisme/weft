import { useRef, useState } from 'react'
import {
  ArrowDownToLine, ArrowRight, ArrowUpToLine, Check, ChevronDown, Download, FileText, History,
  Languages, Layers, ListChecks, Loader2, Pilcrow, Plus, Save, Search, Sparkles, Trash2,
} from 'lucide-react'
import type { TranslationDTO, TranslationLocale } from '../../api/endpoints/translate'
import type { CreatorProjectDTO, ProjectStage } from '../../api/types.gen'
import { BilingualBar, type BilingualViewMode } from '../../components/translation/BilingualBar'
import { TopBarSlot } from '../../components/ui/TopBarSlot'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'
import { useDocsT } from '../../i18n/m18DocsCopy'
import { useM20EditorT } from '../../i18n/m20EditorCopy'
import { useMdBuildT } from '../../i18n/mdBuildCopy'
import { useUIStore } from '../../state/ui'
import { LinkedAssetsPopoverButton } from './BuildHeaderPopovers'
import {
  BuildHeaderOverflowMenu,
  HeaderIconBtn,
  HeaderPopoverSurface,
  type OverflowAction,
} from './BuildHeaderOverflowMenu'
import { BuildProjectSwitcher } from './BuildProjectSwitcher'
import { DocumentTypographyPopover } from './DocumentTypographyPopover'
import type { BuildEditorMode, SaveState } from './useProjectDraft'

export type { BuildEditorMode } from './useProjectDraft'

const STAGES: readonly ProjectStage[] = ['idea', 'building', 'realized', 'monetized']
const MODES: readonly BuildEditorMode[] = ['live', 'split', 'edit', 'preview']
const STAGE_DOT: Record<ProjectStage, string> = {
  idea: 'bg-[var(--ink-3)]',
  building: 'bg-[var(--signal)]',
  realized: 'bg-[var(--ok)]',
  monetized: 'bg-[var(--star)]',
}
/** P1 ≥ 1280px (`xl`), P2 ≥ 1536px (`2xl`); kept mounted so every control stays reachable via `⋯`. */
const P1 = 'hidden xl:inline-flex'
const P2 = 'hidden 2xl:inline-flex'
/** Modes stay mounted for the desktop pill; on `<768px` they are reached through the `⋯` menu. */
const MODE_TRACK_VISIBILITY = 'hidden md:inline-flex'

export interface BuildHeaderProps {
  project: CreatorProjectDTO
  projects: CreatorProjectDTO[]
  switcherOpen: boolean
  onSwitcherOpenChange: (next: boolean) => void
  creating: boolean
  onCreatingChange: (next: boolean) => void
  onSelectProject: (projectId: string) => void
  onCreateProject: (title: string, summary: string) => Promise<void>
  onOpenQuickCreate: () => void
  saveState: SaveState
  dirty: boolean
  saving: boolean
  readOnly: boolean
  syncingTasks: boolean
  runningSkill: boolean
  onToggleSummary: () => void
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
  paragraphFocus: boolean
  onParagraphFocusChange: (next: boolean) => void
  /** Live document title + page icon, shown in the header once the in-page title scrolls away. */
  docTitle: string
  docIcon?: string
  /** Smoothly scrolls the document back to its top (the sticky title is a button). */
  onScrollToTop: () => void
  onScrollToBottom?: () => void
  onOpenFindReplace?: () => void
  onOpenExportModal?: () => void
}

/** No display utility here: the owner composes `hidden md:inline-flex` so the two never fight. */
const TRACK = 'h-7 items-center gap-0.5 rounded-[var(--radius-control)] bg-[var(--bg-well)] p-0.5'
const SEG_ACTIVE = 'bg-[var(--bg-surface)] text-[var(--ink)] shadow-xs'
const SEG_IDLE = 'text-[var(--ink-2)] hover:text-[var(--ink)]'
const SEG = `inline-flex h-6 items-center rounded-[var(--radius-control-sm)] px-1.5 text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-40`

function SaveStatusBadge({ state }: { state: SaveState }) {
  const { ct } = useCraftT()
  const label = state === 'saving' ? ct('build.statusSaving') : state === 'dirty' ? ct('build.statusUnsaved') : ct('build.statusSaved')
  return (
    <span
      data-testid="build-save-status"
      data-state={state}
      className={`inline-flex h-6 shrink-0 items-center gap-1 rounded-full border px-2 text-[11px] font-medium whitespace-nowrap ${
        state === 'dirty' ? 'border-[var(--star-border)] bg-[var(--star-bg)] text-[var(--star)]' : 'border-transparent bg-transparent text-[var(--ink-2)]'
      }`}
    >
      {state === 'saving' ? (
        <Loader2 className="h-3 w-3 animate-spin" />
      ) : state === 'dirty' ? (
        <span className="h-1.5 w-1.5 rounded-full bg-[var(--star)]" />
      ) : (
        <Check className="h-3 w-3 text-[var(--ok)]" />
      )}
      <span>{label}</span>
    </span>
  )
}

/**
 * #25 Single-row 48px header, injected into the shell's `TopBarSlot` when mounted and rendered
 * inline otherwise. Zero bordered chrome buttons. P0 (switcher · stage · mode · save · history ·
 * ⋯ · new) is always visible; P1 (language · Aa · assets) appears ≥1280px; P2 (sync · export ·
 * format bar) ≥1536px — hidden but still mounted, and mirrored inside the `⋯` menu.
 *
 * M19: once the in-page title scrolls out of the document viewport (`buildScrolledPastTitle`), the
 * project switcher cross-fades into the document icon + title; clicking it scrolls back to the top.
 */
export function BuildHeader(props: BuildHeaderProps) {
  const { t } = useI18n()
  const { ct } = useCraftT()
  const { mbt } = useMdBuildT()
  const dt = useDocsT()
  const mt = useM20EditorT()
  const [moreOpen, setMoreOpen] = useState(false)
  const [stageOpen, setStageOpen] = useState(false)
  const [langOpen, setLangOpen] = useState(false)
  const [assetsSignal, setAssetsSignal] = useState(0)
  const titleStuck = useUIStore((s) => s.buildScrolledPastTitle)
  const moreRef = useRef<HTMLButtonElement>(null)
  const stageRef = useRef<HTMLButtonElement>(null)
  const langRef = useRef<HTMLButtonElement>(null)
  const {
    project, projects, switcherOpen, onSwitcherOpenChange, creating, onCreatingChange, onSelectProject,
    onCreateProject, onOpenQuickCreate, saveState, dirty, saving, readOnly, syncingTasks, runningSkill,
    onToggleSummary, onChangeStage, onSave, onSyncTasks, onExportMarkdown, onRunBlueprintSkill,
    onPromoteMonetize, onDelete, bilingualView, onChangeBilingualView, translations, bilingualTarget,
    editorMode, onChangeEditorMode, formatBarOpen, onToggleFormatBar, onInsertAssetRef, onOpenHistory,
    onUpdated, paragraphFocus, onParagraphFocusChange, docTitle, docIcon, onScrollToTop,
    onScrollToBottom, onOpenFindReplace, onOpenExportModal,
  } = props
  // Never hide the switcher while its popover is open: the popover anchors to the trigger.
  const showStickyTitle = titleStuck && !switcherOpen
  const stickyLabel = docTitle.trim() || dt('headerUntitled')

  const canFormat = !readOnly && editorMode !== 'preview' && bilingualView === 'original'
  const modeLabel = (m: BuildEditorMode) => (m === 'live' ? mbt('mode.live') : m === 'split' ? mbt('mode.split') : m === 'edit' ? mbt('mode.source') : mbt('mode.preview'))

  const overflow: OverflowAction[] = [
    { id: 'language', label: dt('headerLanguage'), icon: <Languages className="h-3.5 w-3.5" />, onSelect: () => { setMoreOpen(false); setLangOpen(true) } },
    { id: 'assets', label: dt('headerLinkedAssets'), icon: <Layers className="h-3.5 w-3.5" />, trailing: <span className="font-mono text-[10px] tabular-nums text-[var(--ink-3)]">{(project.assets ?? []).length}</span>, onSelect: () => { setMoreOpen(false); setAssetsSignal((n) => n + 1) } },
    { id: 'sync', label: dt('headerSyncTasks'), icon: <ListChecks className="h-3.5 w-3.5" />, disabled: readOnly || syncingTasks, onSelect: () => { setMoreOpen(false); onSyncTasks() } },
    { id: 'export', label: dt('headerExport'), icon: <Download className="h-3.5 w-3.5" />, onSelect: () => { setMoreOpen(false); onExportMarkdown() } },
    ...(onOpenExportModal ? [{ id: 'exportModal' as const, label: mt('export.menuAction'), icon: <Download className="h-3.5 w-3.5" />, onSelect: () => { setMoreOpen(false); onOpenExportModal() } }] : []),
    ...(onOpenFindReplace ? [{ id: 'find' as const, label: mt('find.menuAction'), icon: <Search className="h-3.5 w-3.5" />, onSelect: () => { setMoreOpen(false); onOpenFindReplace() } }] : []),
    { id: 'jumpTop', label: mt('jump.top'), icon: <ArrowUpToLine className="h-3.5 w-3.5" />, onSelect: () => { setMoreOpen(false); onScrollToTop() } },
    ...(onScrollToBottom ? [{ id: 'jumpBottom' as const, label: mt('jump.bottom'), icon: <ArrowDownToLine className="h-3.5 w-3.5" />, onSelect: () => { setMoreOpen(false); onScrollToBottom() } }] : []),
    { id: 'format', label: dt('headerFormatBar'), icon: <Pilcrow className="h-3.5 w-3.5" />, trailing: <span className="font-mono text-[10px] text-[var(--ink-3)]">{formatBarOpen ? '●' : '○'}</span>, disabled: !canFormat, onSelect: () => { setMoreOpen(false); onToggleFormatBar() } },
    { id: 'history', label: dt('headerHistory'), icon: <History className="h-3.5 w-3.5" />, onSelect: () => { setMoreOpen(false); onOpenHistory() } },
    { id: 'summary', label: dt('headerEditSummary'), icon: <Pilcrow className="h-3.5 w-3.5" />, disabled: readOnly, onSelect: () => { setMoreOpen(false); onToggleSummary() } },
    ...(!readOnly
      ? [
          { id: 'skill' as const, label: t('build.runBlueprintSkill'), icon: <Sparkles className="h-3.5 w-3.5 text-[var(--signal)]" />, disabled: runningSkill, onSelect: () => { setMoreOpen(false); onRunBlueprintSkill() } },
          ...(project.stage !== 'monetized'
            ? [{ id: 'monetize' as const, label: t('build.promoteMonetize'), icon: <ArrowRight className="h-3.5 w-3.5" />, onSelect: () => { setMoreOpen(false); onPromoteMonetize() } }]
            : []),
          { id: 'delete' as const, label: t('common.delete'), icon: <Trash2 className="h-3.5 w-3.5" />, danger: true, onSelect: () => { setMoreOpen(false); onDelete() } },
        ]
      : []),
  ]

  const row = (
    <header data-testid="build-header" className="flex h-12 min-w-0 max-w-full shrink-0 items-center overflow-hidden">
      <div data-testid="build-header-row-1" className="flex h-full min-w-0 flex-1 items-center gap-1.5 px-2.5 md:px-3">
        {/* Lead slot: the switcher and the sticky title share one grid cell and cross-fade (index.css). */}
        <div data-testid="build-header-lead" className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] md:flex-none md:max-w-[168px] [&>*]:col-start-1 [&>*]:row-start-1">
          <div className="weft-header-swap min-w-0" data-dimmed={showStickyTitle ? 'true' : undefined} inert={showStickyTitle}>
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
          </div>
          <button
            type="button"
            data-testid="build-header-doc-title"
            data-visible={showStickyTitle ? 'true' : 'false'}
            aria-hidden={showStickyTitle ? undefined : true}
            tabIndex={showStickyTitle ? 0 : -1}
            title={dt('headerScrollToTop', { title: stickyLabel })}
            aria-label={dt('headerScrollToTop', { title: stickyLabel })}
            onClick={onScrollToTop}
            className="weft-sticky-title inline-flex h-7 max-w-full min-w-0 items-center gap-1.5 justify-self-start self-center rounded-[var(--radius-control)] px-2 text-left text-xs font-semibold text-[var(--ink)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <span aria-hidden="true" className="flex h-4 w-4 shrink-0 items-center justify-center text-[13px] leading-none">
              {docIcon ?? <FileText className="h-3.5 w-3.5 text-[var(--ink-3)]" />}
            </span>
            <span className="min-w-0 truncate">{stickyLabel}</span>
          </button>
        </div>

        {/* P0 · stage compact dropdown pill */}
        <HeaderPopoverSurface
          open={stageOpen}
          onClose={() => setStageOpen(false)}
          triggerRef={stageRef}
          width={180}
          height={160}
          ariaLabel={t('build.title')}
          testId="build-stage-popover"
          trigger={
            <button
              ref={stageRef}
              type="button"
              data-testid="build-stage-trigger"
              aria-haspopup="menu"
              aria-expanded={stageOpen}
              disabled={readOnly}
              onClick={() => setStageOpen((v) => !v)}
              className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[var(--radius-control)] bg-[var(--bg-well)] px-2 text-[11px] font-medium text-[var(--ink)] transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
            >
              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${STAGE_DOT[project.stage]}`} />
              <span className="whitespace-nowrap">{t(`stage.${project.stage}` as const)}</span>
              <ChevronDown className="h-3 w-3 text-[var(--ink-3)]" />
            </button>
          }
        >
          {STAGES.map((st) => (
            <button
              key={st}
              type="button"
              role="menuitem"
              data-testid={`build-stage-${st}`}
              aria-pressed={project.stage === st}
              disabled={readOnly}
              onClick={() => {
                onChangeStage(st)
                setStageOpen(false)
              }}
              className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-xs text-[var(--ink)] hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
            >
              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${STAGE_DOT[st]}`} />
              <span className="flex-1">{t(`stage.${st}` as const)}</span>
              {project.stage === st && <Check className="h-3 w-3 text-[var(--signal)]" />}
            </button>
          ))}
        </HeaderPopoverSurface>

        {/* P0 · mode (desktop inline, mobile via overflow/editor) */}
        <div role="group" aria-label={t('build.blueprint')} data-testid="build-mode-track" className={`${MODE_TRACK_VISIBILITY} ${TRACK} shrink-0`}>
          {MODES.map((m) => (
            <button key={m} type="button" data-testid={`build-mode-${m}`} aria-pressed={editorMode === m} onClick={() => onChangeEditorMode(m)} className={`${SEG} ${editorMode === m ? SEG_ACTIVE : SEG_IDLE}`}>
              {modeLabel(m)}
            </button>
          ))}
        </div>

        {/* P2 · language */}
        <span className={P2}>
          <HeaderPopoverSurface
            open={langOpen}
            onClose={() => setLangOpen(false)}
            triggerRef={langRef}
            role="dialog"
            width={340}
            height={160}
            ariaLabel={dt('headerLanguage')}
            testId="build-language-popover"
            trigger={
              <HeaderIconBtn ref={langRef} testId="build-language-trigger" label={dt('headerLanguage')} onClick={() => setLangOpen((v) => !v)} pressed={langOpen} aria-haspopup="dialog" aria-expanded={langOpen}>
                <Languages className="h-4 w-4" />
              </HeaderIconBtn>
            }
          >
            <BilingualBar
              entityType="project"
              entityId={project.id}
              activeView={bilingualView}
              onChangeView={(next) => {
                onChangeBilingualView(next)
                setLangOpen(false)
              }}
              translations={translations}
              bilingualTarget={bilingualTarget}
              readOnly={readOnly}
              allowBilingualSplit
            />
          </HeaderPopoverSurface>
        </span>

        {/* P1 · Aa typography */}
        <span className={P1} data-testid="build-header-typography">
          <DocumentTypographyPopover paragraphFocus={paragraphFocus} onParagraphFocusChange={onParagraphFocusChange} />
        </span>

        {/* P2 · linked assets */}
        <span className={P2}>
          <LinkedAssetsPopoverButton project={project} readOnly={readOnly} onInsertAssetRef={onInsertAssetRef} onUpdated={onUpdated} openSignal={assetsSignal} />
        </span>

        <div className="hidden min-w-1 flex-1 md:block" />

        {/* P0 · save status */}
        <span className="hidden md:inline-flex shrink-0">
          <SaveStatusBadge state={saveState} />
        </span>

        {/* P0 · save */}
        {!readOnly && (
          <HeaderIconBtn testId="build-save-btn" label={saving ? t('common.saving') : t('common.save')} disabled={!dirty || saving} onClick={onSave}>
            <Save className="h-4 w-4" />
          </HeaderIconBtn>
        )}

        {/* P2 · sync tasks */}
        {!readOnly && (
          <button type="button" data-testid="build-sync-tasks" disabled={syncingTasks} title={mbt('build.syncTasks')} onClick={onSyncTasks} className={`${P2} h-7 items-center gap-1 rounded-[8px] px-2 text-[11px] font-medium text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:opacity-40 cursor-pointer`}>
            {syncingTasks ? <Loader2 className="h-3 w-3 animate-spin" /> : <ListChecks className="h-3.5 w-3.5" />}
            <span>{syncingTasks ? mbt('build.syncingTasks') : mbt('build.syncTasks')}</span>
          </button>
        )}

        {/* P2 · export */}
        <button type="button" data-testid="build-export-md" title={ct('build.exportMd')} onClick={onExportMarkdown} className={`${P2} h-7 items-center gap-1 rounded-[8px] px-2 text-[11px] font-medium text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer`}>
          <Download className="h-3.5 w-3.5" />
          <span>{ct('build.exportMd')}</span>
        </button>

        {/* P2 · format bar toggle */}
        {canFormat && (
          <button type="button" data-testid="build-format-bar-toggle" aria-pressed={formatBarOpen} title={mbt('build.formatBarToggle')} onClick={onToggleFormatBar} className={`${P2} h-7 items-center gap-1 rounded-[8px] px-2 text-[11px] font-medium transition-colors cursor-pointer ${formatBarOpen ? 'bg-[var(--bg-hover)] text-[var(--ink)]' : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'}`}>
            <Pilcrow className="h-3.5 w-3.5" />
            <span>{mbt('build.formatBarToggle')}</span>
          </button>
        )}

        {/* P0 · history */}
        <span className="hidden md:inline-flex">
          <HeaderIconBtn testId="build-history-btn" label={t('revisions.openTitle')} onClick={onOpenHistory}>
            <History className="h-4 w-4" />
          </HeaderIconBtn>
        </span>

        {/* P0 · ⋯ overflow (also the only mode switcher on <768px) */}
        <BuildHeaderOverflowMenu
          open={moreOpen}
          onOpenChange={setMoreOpen}
          triggerRef={moreRef}
          actions={overflow}
          modes={MODES.map((m) => ({ id: m, label: modeLabel(m), active: editorMode === m, onSelect: onChangeEditorMode }))}
          modeGroupLabel={t('build.blueprint')}
        />

        {/* P0 · new project */}
        {!readOnly && (
          <span className="hidden md:inline-flex">
            <HeaderIconBtn testId="build-header-new-project" label={t('build.newProject')} onClick={onOpenQuickCreate}>
              <Plus className="h-4 w-4" />
            </HeaderIconBtn>
          </span>
        )}
      </div>
    </header>
  )

  return <TopBarSlot>{row}</TopBarSlot>
}
