import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { isWeftAPIError } from '../../api/client'
import {
  formatPromptRepoRef,
  getSolution,
  readFile,
  writeFile,
} from '../../api/endpoints/solutions'
import { buildDesignerUrl, buildLibraryUrl, type DesignerMode } from '../../app/router'
import { Button } from '../../components/ui/Button'
import { SplitPane } from '../../components/ui/SplitPane'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { isDraftDirty, makeFileKey, useDraftsStore } from '../../state/drafts'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { LinkedAssetsStrip } from '../library/LinkedAssetsStrip'
import { EvidenceTimeline } from '../vault/EvidenceTimeline'
import { ConflictBanner } from './ConflictBanner'
import { DesignerContractWorkspace } from './DesignerContractWorkspace'
import { DesignerHeader } from './DesignerHeader'
import { DesignerSidebar } from './DesignerSidebar'
import { PreviewPanel } from './PreviewPanel'
import { type PromptEditorHandle } from './PromptEditor/editor'
import { PromptEditorPane } from './PromptEditorPane'

export function DesignerPage() {
  const { t } = useI18n()
  const { repo = '', pkg = '', id = '', role: urlRole = 'main' } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const qc = useQueryClient()

  const rawMode = searchParams.get('mode')
  const mode: DesignerMode =
    rawMode === 'contract' ? 'contract' : rawMode === 'evidence' ? 'evidence' : 'prompt'
  const requestedLocale = searchParams.get('locale') || undefined
  const focusedField = searchParams.get('field') || undefined

  const [showMirror, setShowMirror] = useState(false)
  const [saving, setSaving] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [linkPickerOpen, setLinkPickerOpen] = useState(false)
  const [linkedAssetCount, setLinkedAssetCount] = useState(0)
  const editorRef = useRef<PromptEditorHandle>(null)

  const pushToast = useUIStore((s) => s.pushToast)
  const upsertJob = useUIStore((s) => s.upsertJob)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const authLocked = useUIStore((s) => s.authLocked)
  const writeDisabled = daemonReadonly || authLocked
  const openGitDiffDrawer = useUIStore((s) => s.openGitDiffDrawer)
  const setPreviewVarsBatch = useUIStore((s) => s.setPreviewVarsBatch)
  const toggleLock = useUIStore((s) => s.toggleLock)
  const locksMap = useUIStore((s) => s.locks)

  const openDraft = useDraftsStore((s) => s.openDraft)
  const updateDraft = useDraftsStore((s) => s.updateDraft)
  const markSaved = useDraftsStore((s) => s.markSaved)
  const discardDraft = useDraftsStore((s) => s.discardDraft)
  const markFileConflict = useDraftsStore((s) => s.markFileConflict)

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault()
        setSidebarCollapsed((prev) => !prev)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const solutionQuery = useQuery({
    queryKey: queryKeys.solution(repo, pkg, id),
    queryFn: ({ signal }) => getSolution(repo, pkg, id, signal),
    enabled: Boolean(repo && pkg && id),
  })

  const solution = solutionQuery.data
  const activeRole = useMemo(() => {
    if (!solution?.roles.length) return undefined
    return solution.roles.find((r) => r.name === urlRole) ?? solution.roles[0]
  }, [solution, urlRole])

  const activeVariant = useMemo(() => {
    if (!activeRole?.templates.length) return undefined
    if (requestedLocale) {
      const exact = activeRole.templates.find((tpl) => tpl.locale === requestedLocale)
      if (exact) return exact
    }
    return activeRole.templates.find((tpl) => tpl.locale === 'en') ?? activeRole.templates[0]
  }, [activeRole, requestedLocale])

  const activeLocale = activeVariant?.locale ?? requestedLocale ?? 'en'
  const activeRelPath = activeVariant?.rel_path ?? ''
  const fileKey = activeRelPath ? makeFileKey(repo, pkg, id, activeRelPath) : ''
  const draft = useDraftsStore((s) => (fileKey ? s.drafts[fileKey] : undefined))

  const fileQuery = useQuery({
    queryKey: queryKeys.file(repo, pkg, id, activeRelPath),
    queryFn: ({ signal }) => readFile(repo, pkg, id, activeRelPath, signal),
    enabled: Boolean(repo && pkg && id && activeRelPath),
  })

  useEffect(() => {
    if (fileQuery.data && activeRelPath) {
      openDraft({
        repo,
        pkg,
        id,
        relPath: activeRelPath,
        etag: fileQuery.data.etag,
        content: fileQuery.data.content,
      })
    }
  }, [activeRelPath, fileQuery.data, id, openDraft, pkg, repo])

  const activeText = draft?.text ?? fileQuery.data?.content ?? ''
  const dirty = isDraftDirty(draft)
  const isLegacyZh =
    activeLocale === 'zh-CN' && activeRole?.mirror.state === 'legacy_registered_zh'
  const isReadOnly = writeDisabled || Boolean(fileQuery.data?.read_only) || isLegacyZh

  const declaredNames = useMemo(
    () => (activeRole?.contract?.inputs ?? []).map((i) => i.name),
    [activeRole?.contract?.inputs],
  )
  const lockedIds = useMemo(() => (fileKey ? locksMap[fileKey] ?? [] : []), [fileKey, locksMap])
  const fullEtag = draft?.baseEtag || fileQuery.data?.etag || ''

  const switchMode = (nextMode: DesignerMode, field?: string) => {
    const next = new URLSearchParams(searchParams)
    next.set('mode', nextMode)
    next.set('locale', activeLocale)
    if (field) next.set('field', field)
    else next.delete('field')
    setSearchParams(next, { replace: true })
  }

  const handleSave = useCallback(
    async (overrideEtag?: string) => {
      if (!activeRelPath || !fileKey || isReadOnly) return
      const ifMatch = overrideEtag ?? draft?.baseEtag ?? fileQuery.data?.etag
      if (!ifMatch) {
        pushToast({ tone: 'error', title: 'Missing ETag precondition — reload file before saving.' })
        return
      }
      setSaving(true)
      try {
        const res = await writeFile(repo, pkg, id, activeRelPath, activeText, ifMatch)
        markSaved(fileKey, res.file.etag, res.file.content)
        if (res.refresh_job) upsertJob(res.refresh_job)
        pushToast({
          tone: 'success',
          title: `Saved ${activeRelPath}`,
          description: res.refresh_job
            ? `Triggered contract refresh & catalog validation (${res.refresh_job.id})`
            : 'Exact bytes written atomically.',
        })
        void qc.invalidateQueries({ queryKey: queryKeys.solution(repo, pkg, id) })
        void qc.invalidateQueries({ queryKey: queryKeys.file(repo, pkg, id, activeRelPath) })
        void qc.invalidateQueries({ queryKey: queryKeys.repoStatus(repo) })
      } catch (err) {
        if (isWeftAPIError(err) && (err.status === 412 || err.code === 'REVISION_CONFLICT')) {
          markFileConflict(fileKey, err.currentETag ?? 'server-updated', 'external')
          void qc.invalidateQueries({ queryKey: queryKeys.file(repo, pkg, id, activeRelPath) })
          pushToast({
            tone: 'warning',
            title: 'Save conflict (412 REVISION_CONFLICT)',
            description: 'File changed on disk. Review the conflict banner.',
          })
        } else {
          pushToast({
            tone: 'error',
            title: 'Save failed',
            description: err instanceof Error ? err.message : String(err),
          })
        }
      } finally {
        setSaving(false)
      }
    },
    [
      activeRelPath, activeText, draft?.baseEtag, fileKey, fileQuery.data?.etag, id, isReadOnly,
      markFileConflict, markSaved, pkg, pushToast, qc, repo, upsertJob,
    ],
  )

  const handleReloadConflict = async () => {
    if (!activeRelPath || !fileKey) return
    const fresh = await readFile(repo, pkg, id, activeRelPath)
    discardDraft(fileKey, { etag: fresh.etag, content: fresh.content })
    void qc.invalidateQueries({ queryKey: queryKeys.solution(repo, pkg, id) })
    pushToast({ tone: 'info', title: 'Reloaded latest content from disk' })
  }

  const handleForceOverwrite = async () => {
    if (!activeRelPath) return
    const fresh = await readFile(repo, pkg, id, activeRelPath)
    await handleSave(fresh.etag)
  }

  const handleCopyRef = async () => {
    if (!solution || !activeRole) return
    const ref = formatPromptRepoRef({ repo, pkg, id, version: solution.version, role: activeRole.name, locale: activeLocale })
    await host.copyText(ref)
    pushToast({ tone: 'success', title: 'Copied promptrepo:// ref', description: ref })
  }

  const handleCopyDigest = async () => {
    if (!fullEtag) return
    await host.copyText(fullEtag.replace(/^"|"$/g, ''))
    pushToast({ tone: 'success', title: t('designer.copiedDigest'), description: fullEtag })
  }

  if (solutionQuery.isLoading) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-[var(--text-muted)]">
        {t('designer.loading')}
      </div>
    )
  }

  if (solutionQuery.isError || !solution || !activeRole) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-xs text-[var(--text-secondary)]">
        <p>{t('designer.loadError', { pkg, id })}</p>
        <Link to={buildLibraryUrl({ repo })}>
          <Button variant="secondary">{t('designer.backToLibrary')}</Button>
        </Link>
      </div>
    )
  }

  const varScopeKey = `${repo}/${pkg}/${id}/${activeRole.name}/${activeLocale}`
  const versionedSolutionRef = formatPromptRepoRef({ repo, pkg, id, version: solution.version })
  const fullRoleRef = formatPromptRepoRef({ repo, pkg, id, version: solution.version, role: activeRole.name, locale: activeLocale })
  const currentTemplateDigest = activeVariant?.template_digest || activeRole.contract?.template_digest

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--bg-canvas)]">
      <DesignerHeader
        repo={repo}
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
        onToggleSidebar={() => setSidebarCollapsed((v) => !v)}
        onSwitchMode={(m) => switchMode(m)}
        onToggleMirror={() => setShowMirror((v) => !v)}
        onOpenDiffHistory={() => openGitDiffDrawer(repo, `packages/${pkg}/${id}`)}
        onOpenLinkAsset={() => setLinkPickerOpen(true)}
        onCopyRef={() => void handleCopyRef()}
        onSave={() => void handleSave()}
      />

      <LinkedAssetsStrip
        compact
        hideWhenEmpty
        pickerOpen={linkPickerOpen}
        onPickerOpenChange={setLinkPickerOpen}
        onCountChange={setLinkedAssetCount}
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
          serverText={fileQuery.data?.content}
          busy={saving}
          onReload={() => void handleReloadConflict()}
          onForceOverwrite={() => void handleForceOverwrite()}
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
            onSelectRole={(roleName, loc) => navigate(buildDesignerUrl({ repo, pkg, id, role: roleName, locale: loc, mode }))}
            onJump={(offset) => editorRef.current?.scrollToOffset(offset)}
            onReorder={(nextText) => editorRef.current?.applyTextTransaction(nextText)}
            onToggleLock={(sectionId) => fileKey && toggleLock(fileKey, sectionId)}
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
                  onChange={(nextText) => fileKey && updateDraft(fileKey, nextText)}
                  onTokenClick={(tokenName) => switchMode('contract', tokenName)}
                  onBlockedEdit={() => pushToast({ tone: 'warning', title: 'Section is locally locked', description: 'Unlock it in the Outline tab to edit that range.' })}
                  onSaveShortcut={() => void handleSave()}
                  onCopyDigest={() => void handleCopyDigest()}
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
            <div className="min-h-0 flex-1 overflow-y-auto p-5">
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
                onApplied={() => void qc.invalidateQueries({ queryKey: queryKeys.solution(repo, pkg, id) })}
                onSelectField={(name) => switchMode('contract', name)}
                onLoadCaseVars={(vars, caseName) => {
                  setPreviewVarsBatch(varScopeKey, vars)
                  pushToast({ tone: 'info', title: `Loaded fixture "${caseName}" into Preview` })
                  switchMode('prompt')
                }}
              />
            </div>
          )
        }
      />
    </div>
  )
}
