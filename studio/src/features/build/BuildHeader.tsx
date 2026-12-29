import { useRef, useState } from 'react'
import { Check, ChevronDown, FileText, Languages, Share2 } from 'lucide-react'
import type { TranslationDTO, TranslationLocale } from '../../api/endpoints/translate'
import type { CreatorProjectDTO, ProjectStage } from '../../api/types.gen'
import { BilingualBar, type BilingualViewMode } from '../../components/translation/BilingualBar'
import { WeftIconDisplay } from '../../components/icons/IconPicker'
import { NewButton } from '../../components/page/NewButton'
import { Slot, useSlot } from '../../components/page/Slots'
import { TopBarSlot } from '../../components/ui/TopBarSlot'
import { useI18n } from '../../i18n'
import { useDocsT } from '../../i18n/m18DocsCopy'
import { useM20EditorT } from '../../i18n/m20EditorCopy'
import { useMdBuildT } from '../../i18n/mdBuildCopy'
import { useUIStore } from '../../state/ui'
import { useWindowTitle } from '../../app/windowTitle'
import { LinkedAssetsPopover } from './BuildHeaderPopovers'
import { BuildHeaderOverflowMenu, HeaderIconBtn, HeaderPopoverSurface } from './BuildHeaderOverflowMenu'
import { BuildProjectSwitcher } from './BuildProjectSwitcher'
import { PublishNextStep, SaveStatusBadge, StageDot } from './BuildHeaderStage'
import { DocumentTypographyPopover } from './DocumentTypographyPopover'
import { buildOverflowActions } from './buildOverflowActions'
import type { BuildEditorMode, SaveState } from './useProjectDraft'

export type { BuildEditorMode } from './useProjectDraft'

const STAGES: readonly ProjectStage[] = ['idea', 'building', 'realized', 'monetized']
const MODES: readonly BuildEditorMode[] = ['live', 'split', 'edit', 'preview']

/** What the row shows follows its own width: it sits in the shell's top bar, between the search and the account. */
const ROOMY = 'hidden md:@min-[520px]:inline-flex'
const WIDE = 'hidden @min-[660px]:inline-flex'
const QUIET = 'weft-tool !gap-1.5 !px-2.5'

export interface BuildHeaderProps {
  project: CreatorProjectDTO
  projects: CreatorProjectDTO[]
  onSelectProject: (projectId: string) => void
  onNew?: () => void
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

/**
 * One row in the shell's top bar: which document, how far along it is, how it is written; then whether it is saved, how it
 * looks, what it leans on and who may see it. Everything rarer lives in `⋯`. Once the title in the page has scrolled away,
 * the switcher turns into that title, and a press on it goes back to the top.
 */
export function BuildHeader(props: BuildHeaderProps) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const { mbt } = useMdBuildT()
  const dt = useDocsT()
  const mt = useM20EditorT()
  const [moreOpen, setMoreOpen] = useState(false)
  const [stageOpen, setStageOpen] = useState(false)
  const [switcherOpen, setSwitcherOpen] = useState(false)
  const [langOpen, setLangOpen] = useState(false)
  const [assetsOpen, setAssetsOpen] = useState(false)
  const [assetsAt, setAssetsAt] = useState<'button' | 'more'>('button')
  const [modesInMenu, setModesInMenu] = useState(true)
  const titleStuck = useUIStore((s) => s.buildScrolledPastTitle)
  const moreRef = useRef<HTMLButtonElement>(null)
  const stageRef = useRef<HTMLButtonElement>(null)
  const assetsRef = useRef<HTMLButtonElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const {
    project, projects, onSelectProject, onNew,
    saveState, dirty, saving, readOnly, syncingTasks, runningSkill, onToggleSummary, onChangeStage, onSave, onSyncTasks,
    onExportMarkdown, onRunBlueprintSkill, onPromoteMonetize, onDelete, bilingualView, onChangeBilingualView, translations,
    translationsUnavailable, retryTranslations, bilingualTarget, editorMode, onChangeEditorMode, formatBarOpen, onToggleFormatBar,
    onInsertAssetRef, onOpenHistory, onUpdated, paragraphFocus, onParagraphFocusChange, docTitle, docIcon, onScrollToTop,
    onScrollToBottom, onOpenFindReplace, onOpenExportModal, onOpenShareModal, onSynthesizePrototype, synthesizingPrototype,
  } = props
  // Never hide the switcher while its popover is open: the popover is held at it.
  const showStickyTitle = titleStuck && !switcherOpen
  const stickyLabel = docTitle.trim() || dt('headerUntitled')
  useWindowTitle(stickyLabel, 2)
  const translated = translations.length > 0 || bilingualView !== 'original'

  const canFormat = !readOnly && editorMode !== 'preview' && bilingualView === 'original'
  const modeLabel = (m: BuildEditorMode) => (m === 'live' ? mbt('mode.live') : m === 'split' ? mbt('mode.split') : m === 'edit' ? mbt('mode.source') : mbt('mode.preview'))

  const overflow = buildOverflowActions({
    closeMenu: () => {
      // A dialog opened by this action needs a stable opener, not the menu item about to unmount.
      moreRef.current?.focus({ preventScroll: true })
      setMoreOpen(false)
    },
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
      toPrototype: zh ? '生成交互原型' : 'Generate prototype',
      export: dt('headerExport'),
      exportModal: mt('export.menuAction'),
      find: mt('find.menuAction'),
      jumpTop: mt('jump.top'),
      jumpBottom: mt('jump.bottom'),
      formatBar: dt('headerFormatBar'),
      history: dt('headerHistory'),
      editSummary: dt('headerEditSummary'),
      runSkill: t('build.runBlueprintSkill'),
      promoteMonetize: zh ? '改为已交付' : 'Mark as shipped',
      delete: t('common.delete'),
    },
    actions: {
      onLanguage: () => setLangOpen(true),
      onLinkedAssets: () => { setAssetsAt('more'); setAssetsOpen(true) },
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

  // The name of the document is the name of the place: it stands where every page has its name. A phone has no such line in its top bar.
  const inTopBar = Boolean(useSlot('bar'))
  const lead = (
    // The switcher and the sticky title share one cell and cross-fade (index.css).
    <div data-testid="build-header-lead" className={`grid min-w-0 grid-cols-[minmax(0,1fr)] [&>*]:col-start-1 [&>*]:row-start-1 ${inTopBar ? '-ml-2.5 max-w-[300px]' : 'flex-1 @min-[520px]:max-w-[240px] @min-[520px]:flex-initial'}`}>
      <div className="weft-header-swap min-w-0" data-dimmed={showStickyTitle ? 'true' : undefined} inert={showStickyTitle}>
        <BuildProjectSwitcher projects={projects} activeId={project.id} onOpenChange={setSwitcherOpen} onSelectProject={onSelectProject} onNew={onNew} />
      </div>
      <button type="button" data-testid="build-header-doc-title" data-visible={showStickyTitle ? 'true' : 'false'} aria-hidden={showStickyTitle ? undefined : true} tabIndex={showStickyTitle ? 0 : -1}
        title={dt('headerScrollToTop', { title: stickyLabel })} aria-label={dt('headerScrollToTop', { title: stickyLabel })} onClick={onScrollToTop}
        className="weft-sticky-title weft-tool max-w-full min-w-0 !justify-start justify-self-start !px-2.5 !text-[var(--ink)]">
        <span aria-hidden="true" className="flex h-4 w-4 shrink-0 items-center justify-center">
          <WeftIconDisplay icon={docIcon} fallback={<FileText size={15} className="text-[var(--ink-3)]" />} iconClassName="h-[15px] w-[15px] text-[var(--ink-2)]" emojiClassName="text-[14px] leading-none" />
        </span>
        <span className="min-w-0 truncate font-semibold">{stickyLabel}</span>
      </button>
    </div>
  )

  const row = (
    <div data-testid="build-header" role="region" aria-label={t('build.title')} className="@container flex h-12 w-full min-w-0 max-w-full items-center">
      <div data-testid="build-header-row-1" className="flex h-full min-w-0 flex-1 items-center gap-0.5">
        {!inTopBar && lead}

        <HeaderPopoverSurface open={stageOpen} onClose={() => setStageOpen(false)} triggerRef={stageRef} width={184} align="start" ariaLabel={zh ? '阶段' : 'Stage'} testId="build-stage-popover"
          trigger={
            <button ref={stageRef} type="button" data-testid="build-stage-trigger" title={t(`stage.${project.stage}` as const)} aria-label={t(`stage.${project.stage}` as const)} aria-haspopup="menu" aria-expanded={stageOpen}
              disabled={readOnly} onClick={() => setStageOpen((v) => !v)} className={QUIET}>
              <StageDot stage={project.stage} />
              <span className="hidden @min-[340px]:inline">{t(`stage.${project.stage}` as const)}</span>
              <ChevronDown size={13} className="text-[var(--ink-3)]" />
            </button>
          }>
          {STAGES.map((st) => (
            <button key={st} type="button" role="menuitemradio" data-testid={`build-stage-${st}`} aria-checked={project.stage === st} disabled={readOnly} className="weft-menu-row"
              onClick={() => { onChangeStage(st); setStageOpen(false) }}>
              <StageDot stage={st} />
              <span className="flex-1">{t(`stage.${st}` as const)}</span>
              {project.stage === st && <Check size={16} className="!text-[var(--signal)]" />}
            </button>
          ))}
        </HeaderPopoverSurface>

        <div ref={trackRef} role="group" aria-label={t('build.blueprint')} data-testid="build-mode-track" className={`weft-seg ${ROOMY} shrink-0`}>
          {MODES.map((m) => (
            <button key={m} type="button" data-testid={`build-mode-${m}`} aria-pressed={editorMode === m} onClick={() => onChangeEditorMode(m)}>{modeLabel(m)}</button>
          ))}
        </div>

        <div className="hidden min-w-1 flex-1 @min-[520px]:block" />

        {/* The one next step once the work is real. Nothing else in the row competes with it. */}
        <PublishNextStep stage={project.stage} label={t('monetize.title')} />

        {/* It saves by itself; until it has, a press does it now. */}
        <button type="button" data-testid="build-save-btn" data-state={saveState} aria-label={saveState === 'dirty' && !readOnly ? t('common.save') : undefined} title={readOnly ? undefined : `${t('common.save')} ⌘S`}
          disabled={readOnly || !dirty || saving} onClick={onSave} className={`${ROOMY} ${QUIET} disabled:!opacity-100`}>
          <SaveStatusBadge state={saveState} />
        </button>

        {/* A document with a translation says so; without one the languages wait in `⋯`. */}
        <HeaderPopoverSurface open={langOpen} onClose={() => setLangOpen(false)} triggerRef={moreRef} role="dialog" width={340} ariaLabel={dt('headerLanguage')} testId="build-language-popover"
          trigger={translated && (
            <span className={WIDE}>
              <HeaderIconBtn testId="build-language-trigger" label={dt('headerLanguage')} onClick={() => setLangOpen((v) => !v)} pressed={bilingualView !== 'original'} aria-haspopup="dialog" aria-expanded={langOpen}><Languages size={16} /></HeaderIconBtn>
            </span>
          )}>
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

        <span className={WIDE} data-testid="build-header-typography">
          <DocumentTypographyPopover paragraphFocus={paragraphFocus} onParagraphFocusChange={onParagraphFocusChange} />
        </span>
        <span className={WIDE}>
          <LinkedAssetsPopover project={project} readOnly={readOnly} open={assetsOpen} onOpenChange={(next) => { if (next) setAssetsAt('button'); setAssetsOpen(next) }}
            buttonRef={assetsRef} anchorRef={assetsAt === 'more' ? moreRef : assetsRef} onInsertAssetRef={onInsertAssetRef} onUpdated={onUpdated} />
        </span>
        {onOpenShareModal && (
          <button type="button" data-testid="build-share-btn" onClick={onOpenShareModal} className={`${ROOMY} ${QUIET}`}><Share2 size={15} />{zh ? '分享' : 'Share'}</button>
        )}
        <BuildHeaderOverflowMenu open={moreOpen} triggerRef={moreRef} groups={overflow} modeGroupLabel={t('build.blueprint')}
          onOpenChange={(next) => { if (next) setModesInMenu(!trackRef.current?.offsetParent); setMoreOpen(next) }}
          modes={modesInMenu ? MODES.map((m) => ({ id: m, label: modeLabel(m), active: editorMode === m, onSelect: onChangeEditorMode })) : undefined} />
      </div>
    </div>
  )
  return (
    <>
      {inTopBar && <Slot name="name"><h1 className="weft-place">{lead}</h1></Slot>}
      {inTopBar && onNew && <Slot name="main"><NewButton label={t('build.newProject')} onClick={onNew} testId="build-header-new-project" /></Slot>}
      <TopBarSlot>{row}</TopBarSlot>
    </>
  )
}
