import { useRef, useState } from 'react'
import { Check, ChevronDown, Download, FileText, History, Languages, ListChecks, Loader2, Pilcrow, Plus, Save, Share2 } from 'lucide-react'
import type { TranslationDTO, TranslationLocale } from '../../api/endpoints/translate'
import type { CreatorProjectDTO, ProjectStage } from '../../api/types.gen'
import { BilingualBar, type BilingualViewMode } from '../../components/translation/BilingualBar'
import { WeftIconDisplay } from '../../components/icons/IconPicker'
import { TopBarSlot } from '../../components/ui/TopBarSlot'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'
import { useDocsT } from '../../i18n/m18DocsCopy'
import { useM20EditorT } from '../../i18n/m20EditorCopy'
import { useMdBuildT } from '../../i18n/mdBuildCopy'
import { useUIStore } from '../../state/ui'
import { LinkedAssetsPopoverButton } from './BuildHeaderPopovers'
import { BuildHeaderOverflowMenu, HeaderIconBtn, HeaderPopoverSurface } from './BuildHeaderOverflowMenu'
import { BuildProjectSwitcher } from './BuildProjectSwitcher'
import { PublishNextStep, SaveStatusBadge, StageDot } from './BuildHeaderStage'
import { DocumentTypographyPopover } from './DocumentTypographyPopover'
import { buildOverflowActions } from './buildOverflowActions'
import type { BuildEditorMode, SaveState } from './useProjectDraft'

export type { BuildEditorMode } from './useProjectDraft'

const STAGES: readonly ProjectStage[] = ['idea', 'building', 'realized', 'monetized']
const MODES: readonly BuildEditorMode[] = ['live', 'split', 'edit', 'preview']

/**
 * P1 / P2 follow the header's own width (it sits in the shell top bar slot: window - rails - drawer - ~320px),
 * not the window: P0 alone needs ~550px, P1 adds ~90px and P2 ~180px more. Kept mounted so every control
 * stays reachable via `⋯`.
 */
const P1 = 'hidden @min-[680px]:inline-flex'
const P2 = 'hidden @min-[860px]:inline-flex'
/**
 * The mode pill, history and "new project" are P0 on a roomy header and drop into `⋯` below ~560px of
 * header width (the row would otherwise scroll `⋯` out of reach beside a wide drawer). `md:` keeps phones
 * on the `⋯` menu; the container variant measures the header, not the window. Modes stay mounted.
 */
const P0_WIDE = 'hidden md:@min-[560px]:inline-flex'
const MODE_TRACK_VISIBILITY = P0_WIDE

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
  translationsUnavailable?: boolean
  retryTranslations?: () => void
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
  onOpenShareModal?: () => void
  onSynthesizePrototype?: () => void
  synthesizingPrototype?: boolean
}

/** No display utility here: the owner composes `hidden md:inline-flex` so the two never fight. */
const TRACK = 'h-7 items-center gap-0.5 rounded-[var(--radius-control)] bg-[var(--bg-well)] p-0.5'
const SEG_ACTIVE = 'bg-[var(--bg-surface)] text-[var(--ink)] shadow-xs'
const SEG_IDLE = 'text-[var(--ink-2)] hover:text-[var(--ink)]'
const SEG = `inline-flex h-6 items-center rounded-[var(--radius-control-sm)] px-1 text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-40`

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
  const { locale, t } = useI18n()
  const { ct } = useCraftT()
  const { mbt } = useMdBuildT()
  const dt = useDocsT()
  const mt = useM20EditorT()
  const [moreOpen, setMoreOpen] = useState(false)
  const [stageOpen, setStageOpen] = useState(false)
  const [langOpen, setLangOpen] = useState(false)
  const [assetsSignal, setAssetsSignal] = useState(0)
  const titleStuck = useUIStore((s) => s.buildScrolledPastTitle)
  const rightWideOpen = useUIStore((s) => s.rightDrawerWidth >= 480 && ((s.rightDrawerMode === 'pinned' && s.inspectorOpen) || s.rightDrawerPeeking))
  const moreRef = useRef<HTMLButtonElement>(null)
  const stageRef = useRef<HTMLButtonElement>(null)
  const langRef = useRef<HTMLButtonElement>(null)
  const {
    project, projects, switcherOpen, onSwitcherOpenChange, creating, onCreatingChange, onSelectProject,
    onCreateProject, onOpenQuickCreate, saveState, dirty, saving, readOnly, syncingTasks, runningSkill,
    onToggleSummary, onChangeStage, onSave, onSyncTasks, onExportMarkdown, onRunBlueprintSkill,
    onPromoteMonetize, onDelete, bilingualView, onChangeBilingualView, translations, translationsUnavailable, retryTranslations, bilingualTarget,
    editorMode, onChangeEditorMode, formatBarOpen, onToggleFormatBar, onInsertAssetRef, onOpenHistory,
    onUpdated, paragraphFocus, onParagraphFocusChange, docTitle, docIcon, onScrollToTop,
    onScrollToBottom, onOpenFindReplace, onOpenExportModal, onOpenShareModal,
    onSynthesizePrototype, synthesizingPrototype,
  } = props
  // Never hide the switcher while its popover is open: the popover anchors to the trigger.
  const showStickyTitle = titleStuck && !switcherOpen
  const stickyLabel = docTitle.trim() || dt('headerUntitled')

  const canFormat = !readOnly && editorMode !== 'preview' && bilingualView === 'original'
  const modeLabel = (m: BuildEditorMode) => (m === 'live' ? mbt('mode.live') : m === 'split' ? mbt('mode.split') : m === 'edit' ? mbt('mode.source') : mbt('mode.preview'))

  const overflow = buildOverflowActions({
    closeMenu: () => setMoreOpen(false),
    projectStage: project.stage,
    projectAssetCount: (project.assets ?? []).length,
    readOnly,
    syncingTasks,
    runningSkill,
    synthesizingPrototype,
    hasToPrototype: Boolean(onSynthesizePrototype),
    canFormat,
    formatBarOpen,
    hasExportModal: Boolean(onOpenExportModal),
    hasFindReplace: Boolean(onOpenFindReplace),
    hasScrollToBottom: Boolean(onScrollToBottom),
    labels: {
      language: dt('headerLanguage'),
      linkedAssets: dt('headerLinkedAssets'),
      syncTasks: dt('headerSyncTasks'),
      toPrototype: locale === 'zh-CN' ? '生成交互原型' : 'Generate Prototype',
      export: dt('headerExport'),
      exportModal: mt('export.menuAction'),
      find: mt('find.menuAction'),
      jumpTop: mt('jump.top'),
      jumpBottom: mt('jump.bottom'),
      formatBar: dt('headerFormatBar'),
      history: dt('headerHistory'),
      editSummary: dt('headerEditSummary'),
      runSkill: t('build.runBlueprintSkill'),
      promoteMonetize: t('build.promoteMonetize'),
      delete: t('common.delete'),
    },
    actions: {
      onLanguage: () => setLangOpen(true),
      onLinkedAssets: () => setAssetsSignal((n) => n + 1),
      onSyncTasks,
      onToPrototype: onSynthesizePrototype,
      onExport: onExportMarkdown,
      onExportModal: onOpenExportModal ?? (() => undefined),
      onFind: onOpenFindReplace ?? (() => undefined),
      onJumpTop: onScrollToTop,
      onJumpBottom: onScrollToBottom ?? (() => undefined),
      onToggleFormatBar,
      onHistory: onOpenHistory,
      onToggleSummary,
      onRunSkill: onRunBlueprintSkill,
      onPromoteMonetize,
      onDelete,
    },
  })

  const row = (
    <div data-testid="build-header" role="region" aria-label={t('build.title')} className="@container flex h-12 w-full min-w-0 max-w-full items-center overflow-hidden">
      <div data-testid="build-header-row-1" className="flex h-full min-w-0 flex-1 items-center gap-1 overflow-x-auto px-0.5 [scrollbar-width:none]">
        {/* Lead slot: the switcher and the sticky title share one grid cell and cross-fade (index.css). */}
        <div data-testid="build-header-lead" className={`grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] [&>*]:col-start-1 [&>*]:row-start-1 ${rightWideOpen ? 'md:max-w-[104px]' : '@min-[560px]:flex-none md:max-w-[168px]'}`}>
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
              <WeftIconDisplay icon={docIcon} fallback={<FileText className="h-3.5 w-3.5 text-[var(--ink-3)]" />} iconClassName="h-3.5 w-3.5 text-[var(--signal)]" emojiClassName="text-[13px] leading-none" />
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
              title={t(`stage.${project.stage}` as const)}
              aria-label={t(`stage.${project.stage}` as const)}
              aria-haspopup="menu"
              aria-expanded={stageOpen}
              disabled={readOnly}
              onClick={() => setStageOpen((v) => !v)}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-[var(--radius-control)] bg-[var(--bg-well)] px-1.5 text-[11px] font-medium text-[var(--ink)] transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
            >
              <StageDot stage={project.stage} />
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
              <StageDot stage={st} />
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
              dataUnavailable={translationsUnavailable}
              onRetryData={retryTranslations}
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

        {/* The one next-step action once the work is real: a realized / monetized project points at
            /monetize. Nothing else in the row competes with it. */}
        <PublishNextStep stage={project.stage} label={t('monetize.title')} />

        {onOpenShareModal && (
          <button
            type="button"
            data-testid="build-share-btn"
            title={mt('export.menuAction')}
            onClick={onOpenShareModal}
            className="hidden h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 text-[11px] font-medium text-[var(--ink-2)] transition-colors hover:border-[var(--line-strong)] hover:text-[var(--ink)] md:inline-flex cursor-pointer"
          >
            <Share2 className="h-3.5 w-3.5 shrink-0 text-[var(--signal)]" />
            <span className="hidden @min-[760px]:inline">{mt('export.menuAction').split('/')[1]?.trim() || '分享'}</span>
          </button>
        )}
        {/* P0 · save status */}
        <span className="hidden @min-[860px]:inline-flex shrink-0"><SaveStatusBadge state={saveState} /></span>
        {!readOnly && (
          <HeaderIconBtn testId="build-save-btn" label={saving ? t('common.saving') : t('common.save')} disabled={!dirty || saving} onClick={onSave}>
            <Save className="h-4 w-4" />
          </HeaderIconBtn>
        )}

        {/* P2 · sync tasks */}
        {!readOnly && (
          <button type="button" data-testid="build-sync-tasks" disabled={syncingTasks} title={mbt('build.syncTasks')} aria-label={mbt('build.syncTasks')} onClick={onSyncTasks} className={`${P2} h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-[8px] px-1.5 text-[11px] font-medium text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:opacity-40 cursor-pointer min-[1840px]:px-2`}>
            {syncingTasks ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" /> : <ListChecks className="h-3.5 w-3.5 shrink-0" />}
            <span className="hidden min-[1840px]:inline">{syncingTasks ? mbt('build.syncingTasks') : mbt('build.syncTasks')}</span>
          </button>
        )}

        {/* P2 · export */}
        <button type="button" data-testid="build-export-md" title={ct('build.exportMd')} aria-label={ct('build.exportMd')} onClick={onExportMarkdown} className={`${P2} h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-[8px] px-1.5 text-[11px] font-medium text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer min-[1840px]:px-2`}>
          <Download className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden min-[1840px]:inline">{ct('build.exportMd')}</span>
        </button>
        {/* P2 · format bar toggle */}
        {canFormat && (
          <button type="button" data-testid="build-format-bar-toggle" aria-pressed={formatBarOpen} title={mbt('build.formatBarToggle')} aria-label={mbt('build.formatBarToggle')} onClick={onToggleFormatBar} className={`${P2} h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-[8px] px-1.5 text-[11px] font-medium transition-colors cursor-pointer min-[1840px]:px-2 ${formatBarOpen ? 'bg-[var(--bg-hover)] text-[var(--ink)]' : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'}`}>
            <Pilcrow className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden min-[1840px]:inline">{mbt('build.formatBarToggle')}</span>
          </button>
        )}
        {/* P0 · history */}
        <span className={P0_WIDE}>
          <HeaderIconBtn testId="build-history-btn" label={t('revisions.openTitle')} onClick={onOpenHistory}>
            <History className="h-4 w-4" />
          </HeaderIconBtn>
        </span>
        {/* P0 · ⋯ overflow (also the only mode switcher on <768px) */}
        <BuildHeaderOverflowMenu open={moreOpen} onOpenChange={setMoreOpen} triggerRef={moreRef} actions={overflow} modes={MODES.map((m) => ({ id: m, label: modeLabel(m), active: editorMode === m, onSelect: onChangeEditorMode }))} modeGroupLabel={t('build.blueprint')} />
        {/* P0 · new project */}
        {!readOnly && (
          <span className={P0_WIDE}>
            <HeaderIconBtn testId="build-header-new-project" label={t('build.newProject')} onClick={onOpenQuickCreate}>
              <Plus className="h-4 w-4" />
            </HeaderIconBtn>
          </span>
        )}
      </div>
    </div>
  )
  return <TopBarSlot>{row}</TopBarSlot>
}
