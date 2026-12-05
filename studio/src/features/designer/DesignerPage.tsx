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
import { host } from '../../host'
import { isDraftDirty, makeFileKey, useDraftsStore } from '../../state/drafts'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { ConflictBanner } from './ConflictBanner'
import { ConsistencyPanel } from './ConsistencyPanel'
import { ContractPanel } from './ContractPanel'
import { DesignerHeader } from './DesignerHeader'
import { FixturePanel } from './FixturePanel'
import { MirrorPanel } from './MirrorPanel'
import { PreviewPanel } from './PreviewPanel'
import { PromptEditor, type PromptEditorHandle } from './PromptEditor/editor'
import { OutlinePanel } from './PromptEditor/outline'
import { SnippetPanel } from './PromptEditor/SnippetPanel'
import { RoleRail } from './RoleRail'
import { LinkedAssetsStrip } from '../library/LinkedAssetsStrip'

export function DesignerPage() {
  const { repo = '', pkg = '', id = '', role: urlRole = 'main' } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const qc = useQueryClient()

  const mode: DesignerMode = searchParams.get('mode') === 'contract' ? 'contract' : 'prompt'
  const requestedLocale = searchParams.get('locale') || undefined
  const focusedField = searchParams.get('field') || undefined

  const [showMirror, setShowMirror] = useState(false)
  const [saving, setSaving] = useState(false)
  const editorRef = useRef<PromptEditorHandle>(null)

  const pushToast = useUIStore((s) => s.pushToast)
  const upsertJob = useUIStore((s) => s.upsertJob)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const setPreviewVarsBatch = useUIStore((s) => s.setPreviewVarsBatch)
  const toggleLock = useUIStore((s) => s.toggleLock)
  const locksMap = useUIStore((s) => s.locks)

  const openDraft = useDraftsStore((s) => s.openDraft)
  const updateDraft = useDraftsStore((s) => s.updateDraft)
  const markSaved = useDraftsStore((s) => s.markSaved)
  const discardDraft = useDraftsStore((s) => s.discardDraft)
  const markFileConflict = useDraftsStore((s) => s.markFileConflict)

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
      const exact = activeRole.templates.find((t) => t.locale === requestedLocale)
      if (exact) return exact
    }
    return activeRole.templates.find((t) => t.locale === 'en') ?? activeRole.templates[0]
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
  const isReadOnly = daemonReadonly || Boolean(fileQuery.data?.read_only) || isLegacyZh

  const declaredNames = useMemo(
    () => (activeRole?.contract?.inputs ?? []).map((i) => i.name),
    [activeRole?.contract?.inputs],
  )
  const lockedIds = useMemo(() => (fileKey ? locksMap[fileKey] ?? [] : []), [fileKey, locksMap])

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
    const ref = formatPromptRepoRef({
      repo,
      pkg,
      id,
      version: solution.version,
      role: activeRole.name,
      locale: activeLocale,
    })
    await host.copyText(ref)
    pushToast({ tone: 'success', title: 'Copied promptrepo:// ref', description: ref })
  }

  if (solutionQuery.isLoading) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-[var(--text-muted)]">
        Loading solution designer…
      </div>
    )
  }

  if (solutionQuery.isError || !solution || !activeRole) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-xs text-[var(--text-secondary)]">
        <p>
          Unable to load solution {pkg}/{id}.
        </p>
        <Link to={buildLibraryUrl({ repo })}>
          <Button variant="secondary">Back to Library</Button>
        </Link>
      </div>
    )
  }

  const varScopeKey = `${repo}/${pkg}/${id}/${activeRole.name}/${activeLocale}`
  const versionedSolutionRef = formatPromptRepoRef({ repo, pkg, id, version: solution.version })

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
        saving={saving}
        showMirror={showMirror}
        onSwitchMode={(m) => switchMode(m)}
        onToggleMirror={() => setShowMirror((v) => !v)}
        onCopyRef={() => void handleCopyRef()}
        onSave={() => void handleSave()}
      />

      <LinkedAssetsStrip
        compact
        repoId={repo}
        solutionRef={versionedSolutionRef}
        role={activeRole.name}
        locale={activeLocale}
        currentTemplateDigest={activeVariant?.template_digest || activeRole.contract?.template_digest}
        readOnly={daemonReadonly}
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

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <RoleRail
          solutionKey={solution.key}
          roles={solution.roles}
          activeRole={activeRole.name}
          activeLocale={activeLocale}
          onSelect={(roleName, loc) =>
            navigate(buildDesignerUrl({ repo, pkg, id, role: roleName, locale: loc, mode }))
          }
        />

        {mode === 'prompt' ? (
          <>
            <div className="hidden w-60 shrink-0 flex-col border-r border-[var(--border-hairline)] bg-[var(--bg-panel)] lg:flex">
              <OutlinePanel
                text={activeText}
                lockedIds={lockedIds}
                readOnly={isReadOnly}
                onJump={(offset) => editorRef.current?.scrollToOffset(offset)}
                onReorder={(nextText) => editorRef.current?.applyTextTransaction(nextText)}
                onToggleLock={(sectionId) => fileKey && toggleLock(fileKey, sectionId)}
              />
              <SnippetPanel
                extensions={solution.extensions}
                readOnly={isReadOnly}
                onInsert={(snippet) => editorRef.current?.insertAtCursor(snippet)}
              />
            </div>

            <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
              <div className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-panel)] px-3.5 py-1.5 font-mono text-[11px] text-[var(--text-muted)]">
                <span>{activeRelPath}</span>
                <span>{draft?.baseEtag || fileQuery.data?.etag || ''}</span>
              </div>
              <div className="min-h-0 flex-1 overflow-hidden">
                <PromptEditor
                  ref={editorRef}
                  value={activeText}
                  declaredNames={declaredNames}
                  lockedSectionIds={lockedIds}
                  readOnly={isReadOnly}
                  onChange={(nextText) => fileKey && updateDraft(fileKey, nextText)}
                  onTokenClick={(tokenName) => switchMode('contract', tokenName)}
                  onBlockedEdit={() =>
                    pushToast({
                      tone: 'warning',
                      title: 'Section is locally locked',
                      description: 'Unlock it in the Outline panel to edit that range.',
                    })
                  }
                  onSaveShortcut={() => void handleSave()}
                />
              </div>
              {showMirror && (
                <div className="h-[42%] shrink-0 overflow-hidden">
                  <MirrorPanel
                    solutionKey={solution.key}
                    canonicalText={activeText}
                    mirror={activeRole.mirror}
                  />
                </div>
              )}
            </div>

            <PreviewPanel
              solutionKey={solution.key}
              roleName={activeRole.name}
              locale={activeLocale}
              promptText={activeText}
              contract={activeRole.contract}
            />
          </>
        ) : (
          <>
            <div className="min-w-0 flex-1 overflow-hidden">
              <ContractPanel
                key={`${solution.key.id}:${activeRole.name}:${activeLocale}:${focusedField ?? ''}`}
                solutionKey={solution.key}
                solutionEtag={solution.revision.etag}
                roleName={activeRole.name}
                locale={activeLocale}
                contract={activeRole.contract}
                focusedField={focusedField}
                readOnly={daemonReadonly}
                onApplied={() =>
                  void qc.invalidateQueries({ queryKey: queryKeys.solution(repo, pkg, id) })
                }
              />
            </div>
            <aside className="flex w-80 shrink-0 flex-col overflow-hidden border-l border-[var(--border-hairline)] bg-[var(--bg-panel)]">
              <ConsistencyPanel
                solutionKey={solution.key}
                solutionEtag={solution.revision.etag}
                roleName={activeRole.name}
                locale={activeLocale}
                promptText={activeText}
                contract={activeRole.contract}
                serverConsistency={activeRole.consistency}
                readOnly={daemonReadonly}
                onApplied={() =>
                  void qc.invalidateQueries({ queryKey: queryKeys.solution(repo, pkg, id) })
                }
                onSelectField={(name) => switchMode('contract', name)}
              />
              <FixturePanel
                solutionKey={solution.key}
                roleName={activeRole.name}
                locale={activeLocale}
                fixtures={activeRole.fixtures}
                tutorials={activeRole.tutorials}
                onLoadCaseVars={(vars, caseName) => {
                  setPreviewVarsBatch(varScopeKey, vars)
                  pushToast({
                    tone: 'info',
                    title: `Loaded fixture "${caseName}" into Preview`,
                  })
                  switchMode('prompt')
                }}
              />
            </aside>
          </>
        )}
      </div>
    </div>
  )
}
