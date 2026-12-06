import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, FileCode2, History, Wand2 } from 'lucide-react'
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
import { useI18n } from '../../i18n'
import { isDraftDirty, makeFileKey, useDraftsStore } from '../../state/drafts'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { ComposeStudio } from './ComposeStudio'
import { DesignerAuthorWorkspace } from './DesignerAuthorWorkspace'
import { type PromptEditorHandle } from './PromptEditor/editor'

const EMPTY_LOCKS: string[] = []

export function DesignerPage() {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
  const { repo = '', pkg = '', id = '', role: urlRole = 'main' } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const qc = useQueryClient()

  const rawMode = searchParams.get('mode')
  const mode: DesignerMode =
    rawMode === 'contract'
      ? 'contract'
      : rawMode === 'evidence'
        ? 'evidence'
        : rawMode === 'author' || rawMode === 'prompt'
          ? 'prompt'
          : 'compose'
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
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'b' && mode !== 'compose') {
        e.preventDefault()
        setSidebarCollapsed((prev) => !prev)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [mode])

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
  const lockedIds = fileKey ? (locksMap[fileKey] ?? EMPTY_LOCKS) : EMPTY_LOCKS
  const fullEtag = draft?.baseEtag || fileQuery.data?.etag || ''

  const switchMode = (nextMode: DesignerMode, field?: string) => {
    const next = new URLSearchParams(searchParams)
    if (nextMode === 'compose') next.delete('mode')
    else next.set('mode', nextMode === 'prompt' ? 'author' : nextMode)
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
        pushToast({
          tone: 'error',
          title: isZh ? '缺少 ETag 版本校验，请刷新后保存。' : 'Missing ETag precondition — reload before saving.',
        })
        return
      }
      setSaving(true)
      try {
        const res = await writeFile(repo, pkg, id, activeRelPath, activeText, ifMatch)
        markSaved(fileKey, res.file.etag, res.file.content)
        if (res.refresh_job) upsertJob(res.refresh_job)
        pushToast({
          tone: 'success',
          title: isZh ? `已保存 ${activeRelPath}` : `Saved ${activeRelPath}`,
        })
        void qc.invalidateQueries({ queryKey: queryKeys.solution(repo, pkg, id) })
        void qc.invalidateQueries({ queryKey: queryKeys.file(repo, pkg, id, activeRelPath) })
        void qc.invalidateQueries({ queryKey: queryKeys.repoStatus(repo) })
      } catch (err) {
        if (isWeftAPIError(err) && (err.status === 412 || err.code === 'REVISION_CONFLICT')) {
          markFileConflict(fileKey, err.currentETag ?? 'server-updated', 'external')
          void qc.invalidateQueries({ queryKey: queryKeys.file(repo, pkg, id, activeRelPath) })
          pushToast({ tone: 'warning', title: isZh ? '文件保存冲突 (412)' : 'Save conflict (412)' })
        } else {
          pushToast({
            tone: 'error',
            title: isZh ? '保存失败' : 'Save failed',
            description: err instanceof Error ? err.message : String(err),
          })
        }
      } finally {
        setSaving(false)
      }
    },
    [
      activeRelPath, activeText, draft?.baseEtag, fileKey, fileQuery.data?.etag, id, isReadOnly,
      isZh, markFileConflict, markSaved, pkg, pushToast, qc, repo, upsertJob,
    ],
  )

  const handleReloadConflict = async () => {
    if (!activeRelPath || !fileKey) return
    const fresh = await readFile(repo, pkg, id, activeRelPath)
    discardDraft(fileKey, { etag: fresh.etag, content: fresh.content })
    void qc.invalidateQueries({ queryKey: queryKeys.solution(repo, pkg, id) })
    pushToast({ tone: 'info', title: isZh ? '已重新加载磁盘最新版本' : 'Reloaded latest from disk' })
  }

  const handleForceOverwrite = async () => {
    if (!activeRelPath) return
    const fresh = await readFile(repo, pkg, id, activeRelPath)
    await handleSave(fresh.etag)
  }

  const handleCopyRef = async () => {
    if (!solution || !activeRole) return
    const ref = formatPromptRepoRef({
      repo, pkg, id, version: solution.version, role: activeRole.name, locale: activeLocale,
    })
    await host.copyText(ref)
    pushToast({ tone: 'success', title: t('designer.copied'), description: ref })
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
  const fullRoleRef = formatPromptRepoRef({
    repo, pkg, id, version: solution.version, role: activeRole.name, locale: activeLocale,
  })
  const currentTemplateDigest = activeVariant?.template_digest || activeRole.contract?.template_digest

  if (mode === 'compose') {
    return (
      <div className="flex h-full min-h-0 flex-col bg-[var(--bg-canvas)]">
        <div className="mx-auto flex w-full max-w-[1320px] flex-wrap items-center justify-between gap-3 px-6 pt-5 sm:px-8">
          <button
            type="button"
            onClick={() => navigate(buildLibraryUrl({ repo }))}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--bg-panel)] px-3.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{t('nav.backToGallery')}</span>
          </button>

          <div className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-panel)] p-1 text-xs">
            <button
              type="button"
              data-testid="designer-nav-compose"
              onClick={() => switchMode('compose')}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 py-1 font-semibold text-[var(--accent-fg)] cursor-pointer"
            >
              <Wand2 className="h-3.5 w-3.5" />
              <span>{t('nav.modeCompose')}</span>
            </button>
            <button
              type="button"
              data-testid="designer-nav-author"
              onClick={() => switchMode('prompt')}
              className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <FileCode2 className="h-3.5 w-3.5" />
              <span>{t('nav.modeAuthor')}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => openGitDiffDrawer(repo, `packages/${pkg}/${id}`)}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--bg-panel)] px-3.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <History className="h-3.5 w-3.5" />
            <span>{t('nav.historyDiff')}</span>
          </button>
        </div>

        <div className="min-h-0 flex-1">
          <ComposeStudio
            solution={solution}
            activeRole={activeRole}
            activeLocale={activeLocale}
            promptText={activeText}
            promptRef={fullRoleRef}
            templateDigest={currentTemplateDigest || fullEtag}
            onSelectRole={(roleName, loc) =>
              navigate(buildDesignerUrl({ repo, pkg, id, role: roleName, locale: loc, mode: 'compose' }))
            }
          />
        </div>
      </div>
    )
  }

  return (
    <DesignerAuthorWorkspace
      editorRef={editorRef}
      repo={repo}
      pkg={pkg}
      id={id}
      solution={solution}
      activeRole={activeRole}
      activeLocale={activeLocale}
      activeRelPath={activeRelPath}
      activeText={activeText}
      declaredNames={declaredNames}
      lockedIds={lockedIds}
      fullEtag={fullEtag}
      currentTemplateDigest={currentTemplateDigest}
      versionedSolutionRef={versionedSolutionRef}
      fullRoleRef={fullRoleRef}
      mode={mode}
      focusedField={focusedField}
      draft={draft}
      serverText={fileQuery.data?.content}
      dirty={dirty}
      isReadOnly={isReadOnly}
      writeDisabled={writeDisabled}
      saving={saving}
      showMirror={showMirror}
      sidebarCollapsed={sidebarCollapsed}
      linkPickerOpen={linkPickerOpen}
      linkedAssetCount={linkedAssetCount}
      onToggleSidebar={() => setSidebarCollapsed((v) => !v)}
      onSwitchMode={switchMode}
      onToggleMirror={() => setShowMirror((v) => !v)}
      onOpenDiffHistory={() => openGitDiffDrawer(repo, `packages/${pkg}/${id}`)}
      onOpenLinkAsset={() => setLinkPickerOpen(true)}
      onLinkPickerOpenChange={setLinkPickerOpen}
      onLinkedAssetCountChange={setLinkedAssetCount}
      onCopyRef={() => void handleCopyRef()}
      onCopyDigest={() => void handleCopyDigest()}
      onSave={() => void handleSave()}
      onReloadConflict={() => void handleReloadConflict()}
      onForceOverwrite={() => void handleForceOverwrite()}
      onSelectRole={(roleName, loc) =>
        navigate(buildDesignerUrl({ repo, pkg, id, role: roleName, locale: loc, mode: mode === 'prompt' ? 'author' : mode }))
      }
      onChangeText={(nextText) => fileKey && updateDraft(fileKey, nextText)}
      onToggleLock={(sectionId) => fileKey && toggleLock(fileKey, sectionId)}
      onBlockedEdit={() =>
        pushToast({ tone: 'warning', title: isZh ? '当前章节已锁定' : 'Section is locally locked' })
      }
      onAppliedContract={() => void qc.invalidateQueries({ queryKey: queryKeys.solution(repo, pkg, id) })}
      onLoadCaseVars={(vars, caseName) => {
        setPreviewVarsBatch(varScopeKey, vars)
        pushToast({
          tone: 'info',
          title: isZh ? `已将用例「${caseName}」载入预览` : `Loaded fixture "${caseName}"`,
        })
        switchMode('prompt')
      }}
    />
  )
}
