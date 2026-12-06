import { type RefObject } from 'react'
import type { RoleDTO, SolutionDetailDTO } from '../../api/types.gen'
import type { DesignerMode } from '../../app/router'
import { SplitPane } from '../../components/ui/SplitPane'
import { useI18n } from '../../i18n'
import type { DraftEntry } from '../../state/drafts'
import { LinkedAssetsStrip } from '../library/LinkedAssetsStrip'
import { EvidenceTimeline } from '../vault/EvidenceTimeline'
import { ConflictBanner } from './ConflictBanner'
import { DesignerContractWorkspace } from './DesignerContractWorkspace'
import { DesignerHeader } from './DesignerHeader'
import { DesignerSidebar } from './DesignerSidebar'
import { PreviewPanel } from './PreviewPanel'
import { type PromptEditorHandle } from './PromptEditor/editor'
import { PromptEditorPane } from './PromptEditorPane'

interface DesignerAuthorWorkspaceProps {
  editorRef: RefObject<PromptEditorHandle | null>
  repo: string
  pkg: string
  id: string
  solution: SolutionDetailDTO
  activeRole: RoleDTO
  activeLocale: string
  activeRelPath: string
  activeText: string
  declaredNames: string[]
  lockedIds: string[]
  fullEtag: string
  currentTemplateDigest?: string
  versionedSolutionRef: string
  fullRoleRef: string
  mode: DesignerMode
  focusedField?: string
  draft?: DraftEntry
  serverText?: string
  dirty: boolean
  isReadOnly: boolean
  writeDisabled: boolean
  saving: boolean
  showMirror: boolean
  sidebarCollapsed: boolean
  linkPickerOpen: boolean
  linkedAssetCount: number
  onToggleSidebar: () => void
  onSwitchMode: (mode: DesignerMode, field?: string) => void
  onToggleMirror: () => void
  onOpenDiffHistory: () => void
  onOpenLinkAsset: () => void
  onLinkPickerOpenChange: (open: boolean) => void
  onLinkedAssetCountChange: (count: number) => void
  onCopyRef: () => void
  onCopyDigest: () => void
  onSave: () => void
  onReloadConflict: () => void
  onForceOverwrite: () => void
  onSelectRole: (roleName: string, locale: string) => void
  onChangeText: (nextText: string) => void
  onToggleLock: (sectionId: string) => void
  onBlockedEdit: () => void
  onAppliedContract: () => void
  onLoadCaseVars: (vars: Record<string, string>, caseName: string) => void
}

export function DesignerAuthorWorkspace({
  editorRef,
  repo,
  pkg,
  id,
  solution,
  activeRole,
  activeLocale,
  activeRelPath,
  activeText,
  declaredNames,
  lockedIds,
  fullEtag,
  currentTemplateDigest,
  versionedSolutionRef,
  fullRoleRef,
  mode,
  focusedField,
  draft,
  serverText,
  dirty,
  isReadOnly,
  writeDisabled,
  saving,
  showMirror,
  sidebarCollapsed,
  linkPickerOpen,
  linkedAssetCount,
  onToggleSidebar,
  onSwitchMode,
  onToggleMirror,
  onOpenDiffHistory,
  onOpenLinkAsset,
  onLinkPickerOpenChange,
  onLinkedAssetCountChange,
  onCopyRef,
  onCopyDigest,
  onSave,
  onReloadConflict,
  onForceOverwrite,
  onSelectRole,
  onChangeText,
  onToggleLock,
  onBlockedEdit,
  onAppliedContract,
  onLoadCaseVars,
}: DesignerAuthorWorkspaceProps) {
  useI18n()

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--bg-canvas)] pt-16">
      <DesignerHeader
        pkg={pkg}
        id={id}
        version={solution.version}
        roleName={activeRole.name}
        locale={activeLocale}
        mode={mode}
        dirty={dirty}
        readOnly={isReadOnly}
        writeDisabled={writeDisabled}
        saving={saving}
        showMirror={showMirror}
        sidebarCollapsed={sidebarCollapsed}
        linkedAssetCount={linkedAssetCount}
        onToggleSidebar={onToggleSidebar}
        onSwitchMode={(m) => onSwitchMode(m)}
        onToggleMirror={onToggleMirror}
        onOpenDiffHistory={onOpenDiffHistory}
        onOpenLinkAsset={onOpenLinkAsset}
        onCopyRef={onCopyRef}
        onSave={onSave}
      />

      <LinkedAssetsStrip
        compact
        hideWhenEmpty
        pickerOpen={linkPickerOpen}
        onPickerOpenChange={onLinkPickerOpenChange}
        onCountChange={onLinkedAssetCountChange}
        repoId={repo}
        solutionRef={versionedSolutionRef}
        role={activeRole.name}
        locale={activeLocale}
        currentTemplateDigest={currentTemplateDigest}
        readOnly={writeDisabled}
      />

      {draft?.conflict && (
        <ConflictBanner
          conflict={draft.conflict}
          localText={activeText}
          serverText={serverText}
          busy={saving}
          onReload={onReloadConflict}
          onForceOverwrite={onForceOverwrite}
        />
      )}

      <SplitPane
        fixedSide="left"
        defaultSize={244}
        minSize={196}
        maxSize={360}
        storageKey="weft-split-designer-left"
        collapsed={sidebarCollapsed}
        left={
          <DesignerSidebar
            mode={mode}
            solutionKey={solution.key}
            roles={solution.roles}
            activeRole={activeRole.name}
            activeLocale={activeLocale}
            text={activeText}
            lockedIds={lockedIds}
            extensions={solution.extensions}
            readOnly={isReadOnly}
            onSelectRole={onSelectRole}
            onJump={(offset) => editorRef.current?.scrollToOffset(offset)}
            onReorder={(nextText) => editorRef.current?.applyTextTransaction(nextText)}
            onToggleLock={onToggleLock}
            onInsertSnippet={(snippet) => editorRef.current?.insertAtCursor(snippet)}
          />
        }
        right={
          mode === 'prompt' ? (
            <SplitPane
              fixedSide="right"
              defaultSize={360}
              minSize={260}
              maxSize={560}
              storageKey="weft-split-designer-preview"
              left={
                <PromptEditorPane
                  editorRef={editorRef}
                  solutionKey={solution.key}
                  relPath={activeRelPath}
                  fullEtag={fullEtag}
                  text={activeText}
                  declaredNames={declaredNames}
                  lockedSectionIds={lockedIds}
                  readOnly={isReadOnly}
                  showMirror={showMirror}
                  mirror={activeRole.mirror}
                  onChange={onChangeText}
                  onTokenClick={(tokenName) => onSwitchMode('contract', tokenName)}
                  onBlockedEdit={onBlockedEdit}
                  onSaveShortcut={onSave}
                  onCopyDigest={onCopyDigest}
                />
              }
              right={
                <PreviewPanel
                  solutionKey={solution.key}
                  roleName={activeRole.name}
                  locale={activeLocale}
                  promptText={activeText}
                  contract={activeRole.contract}
                  promptRef={fullRoleRef}
                  templateDigest={currentTemplateDigest || fullEtag}
                />
              }
            />
          ) : mode === 'evidence' ? (
            <div className="min-h-0 flex-1 overflow-y-auto p-6">
              <EvidenceTimeline
                solutionRef={versionedSolutionRef}
                role={activeRole.name}
                locale={activeLocale}
                currentTemplateDigest={currentTemplateDigest}
              />
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 overflow-hidden">
              <DesignerContractWorkspace
                solutionKey={solution.key}
                solutionEtag={solution.revision.etag}
                activeRole={activeRole}
                activeLocale={activeLocale}
                activeText={activeText}
                focusedField={focusedField}
                readOnly={writeDisabled}
                onApplied={onAppliedContract}
                onSelectField={(name) => onSwitchMode('contract', name)}
                onLoadCaseVars={onLoadCaseVars}
              />
            </div>
          )
        }
      />
    </div>
  )
}
