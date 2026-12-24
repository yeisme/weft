import { useI18n } from '../../i18n'
import { formatCopy } from '../../i18n/formatCopy'
import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  AlertCircle, ArrowRight, Bookmark, BookOpen, CheckCircle2,
  FolderArchive, FolderOpen, FolderTree, Loader2, Search, Upload,
} from 'lucide-react'
import { runVaultImport, type ImportSource, type VaultImportResponse, type VaultImportSampleItem } from '../../api/endpoints/import'
import { listCollections } from '../../api/endpoints/vault'
import { formatActionError } from '../../api/errorMessage'
import type { CollectionDTO } from '../../api/types.gen'
import { buildLibraryUrl } from '../../app/router'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Field, Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { buildFolderPathOptions } from './folderTree'
import { IMPORT_SOURCE_META, useImportWizardT } from './importWizardCopy'

export interface ImportWizardModalProps {
  open: boolean
  onClose: () => void
  folders?: CollectionDTO[]
  defaultCollectionId?: string
  onImported?: (result: VaultImportResponse) => void
}

const SOURCE_ICONS: Record<ImportSource, typeof FolderArchive> = {
  eagle: FolderArchive, obsidian: BookOpen, bookmarks: Bookmark, dir: FolderTree,
}

const VAULT_INVALIDATE_KEYS = [
  queryKeys.vaultAssetsAll, queryKeys.vaultFacets, queryKeys.vaultCollectionsAll, queryKeys.tags, queryKeys.insights,
] as const

export function ImportWizardModal(props: ImportWizardModalProps) {
  if (!props.open) return null
  return <ImportWizardModalInner key={props.defaultCollectionId ?? '__root__'} {...props} />
}

function ImportWizardModalInner({ open, onClose, folders, defaultCollectionId, onImported }: ImportWizardModalProps) {
  const wt = useImportWizardT()
  const { locale } = useI18n()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)

  const [source, setSource] = useState<ImportSource>('eagle')
  const [localPath, setLocalPath] = useState('')
  const [collectionId, setCollectionId] = useState(defaultCollectionId ?? '')
  const [busyMode, setBusyMode] = useState<'preview' | 'import' | null>(null)
  const [preview, setPreview] = useState<VaultImportResponse | null>(null)
  const [result, setResult] = useState<VaultImportResponse | null>(null)
  const [errorState, setErrorState] = useState<{ title: string; description?: string } | null>(null)

  const foldersQuery = useQuery({
    queryKey: queryKeys.vaultCollections('folder'),
    queryFn: ({ signal }) => listCollections({ kind: 'folder' }, signal),
    enabled: open && !folders,
    staleTime: 20_000,
    retry: false,
  })

  const folderOptions = useMemo(() => {
    const nested = buildFolderPathOptions(folders ?? foldersQuery.data?.items ?? [])
    return [{ value: '', label: wt('folderRootOption') }, ...nested.map((o) => ({ value: o.value, label: o.label }))]
  }, [folders, foldersQuery.data?.items, wt])

  const activeSource = IMPORT_SOURCE_META.find((item) => item.id === source) ?? IMPORT_SOURCE_META[0]

  const resetFeedback = () => { setPreview(null); setResult(null); setErrorState(null) }

  const executeImport = async (dryRun: boolean) => {
    const trimmed = localPath.trim()
    if (!trimmed) { setErrorState({ title: wt('pathRequiredError') }); return }
    if (busyMode) return
    setBusyMode(dryRun ? 'preview' : 'import')
    setErrorState(null)
    try {
      const res = await runVaultImport({
        source, path: trimmed, dry_run: dryRun, collection_id: collectionId || undefined, recursive: true,
      })
      if (dryRun) {
        setPreview(res)
        setResult(null)
      } else {
        setResult(res)
        setPreview(null)
        for (const queryKey of VAULT_INVALIDATE_KEYS) void qc.invalidateQueries({ queryKey })
        onImported?.(res)
        pushToast({
          tone: 'success',
          title: wt('resultToastTitle'),
          description: wt('resultToastDesc', {
            imported: res.imported, deduplicated: res.deduplicated, skipped: res.skipped,
          }),
        })
      }
    } catch (err) {
      const formatted = formatActionError(err, wt('errorFallback'))
      setErrorState(formatted)
      pushToast({ tone: 'error', ...formatted })
    } finally {
      setBusyMode(null)
    }
  }

  const activeSummary = result ?? preview
  const sampleItems: VaultImportSampleItem[] = activeSummary
    ? activeSummary.samples?.length > 0
      ? activeSummary.samples
      : (activeSummary.sample_titles ?? []).map((title): VaultImportSampleItem => ({ title }))
    : []

  const handleJumpToFolder = () => {
    const targetId = result?.collection_id || collectionId
    if (!targetId) return
    onClose()
    navigate(buildLibraryUrl({ folder: targetId }))
  }

  return (
    <Modal open={open} onClose={onClose} title={wt('title')} subtitle={wt('subtitle')} widthClass="max-w-xl">
      <div className="space-y-4 text-xs" data-testid="import-wizard-modal">
        <Field label={wt('sourceLabel')} as="div">
          <div className="grid grid-cols-2 gap-2" role="group" aria-label={wt('sourceLabel')}>
            {IMPORT_SOURCE_META.map(({ id, labelKey, descKey }) => {
              const Icon = SOURCE_ICONS[id]
              const selected = source === id
              return (
                <button
                  key={id}
                  type="button"
                  data-testid={`import-source-${id}`}
                  aria-pressed={selected}
                  disabled={busyMode !== null}
                  onClick={() => { setSource(id); resetFeedback() }}
                  className={`flex cursor-pointer items-start gap-2.5 rounded-[10px] border px-3 py-2.5 text-left transition-colors disabled:opacity-50 ${
                    selected
                      ? 'border-[var(--signal)] bg-[var(--signal-bg)] text-[var(--ink)]'
                      : 'border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${selected ? 'text-[var(--signal)]' : 'text-[var(--ink-3)]'}`} />
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-[var(--ink)]">{wt(labelKey)}</span>
                    <span className="mt-0.5 block truncate text-[10.5px] text-[var(--ink-3)]">{wt(descKey)}</span>
                  </span>
                </button>
              )
            })}
          </div>
        </Field>

        <Field label={wt('pathLabel')} htmlFor="import-wizard-path" hint={wt('pathHint')} required>
          <Input
            id="import-wizard-path"
            data-testid="import-wizard-path-input"
            mono
            value={localPath}
            disabled={busyMode !== null}
            placeholder={wt(activeSource.placeholderKey)}
            onChange={(e) => { setLocalPath(e.target.value); resetFeedback() }}
          />
        </Field>

        <Field label={wt('folderLabel')} as="div">
          <CustomSelect
            value={collectionId}
            onChange={setCollectionId}
            disabled={busyMode !== null}
            className="w-full"
            ariaLabel={wt('folderLabel')}
            dataTestId="import-wizard-folder-select"
            leadingIcon={<FolderOpen className="h-3.5 w-3.5" />}
            options={folderOptions}
          />
        </Field>

        {errorState && (
          <div role="alert" data-testid="import-wizard-error" className="flex items-start gap-2 rounded-[10px] border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2.5 text-[var(--danger)]">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <div className="min-w-0">
              <div className="font-medium">{errorState.title}</div>
              {errorState.description && <div className="mt-0.5 text-[11px] opacity-90">{errorState.description}</div>}
            </div>
          </div>
        )}

        {activeSummary && (
          <div
            data-testid={result ? 'import-wizard-result' : 'import-wizard-preview'}
            className={`space-y-3 rounded-[12px] border p-3.5 ${
              result ? 'border-[var(--ok-border)] bg-[var(--ok-bg)]' : 'border-[var(--line)] bg-[var(--bg-well)]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-medium text-[var(--ink)]">
                {result ? <CheckCircle2 className="h-3.5 w-3.5 text-[var(--ok)]" /> : <Search className="h-3.5 w-3.5 text-[var(--signal)]" />}
                <span>{result ? wt('resultTitle') : wt('previewTitle')}</span>
              </div>
              <span className="font-mono text-[10.5px] text-[var(--ink-3)]">
                {result ? wt('skippedMeta', { count: activeSummary.skipped }) : wt('previewNoWrite')}
              </span>
            </div>

            <div className="grid grid-cols-4 gap-2">
              {[
                { label: result ? wt('stat.imported') : wt('stat.new'), val: activeSummary.imported },
                { label: wt('stat.deduped'), val: activeSummary.deduplicated },
                { label: wt('stat.folders'), val: activeSummary.folders_count },
                { label: wt('stat.tags'), val: activeSummary.tags_count },
              ].map((stat) => (
                <div key={stat.label} className="rounded-[var(--radius-control-sm)] bg-[var(--bg-well)] px-2.5 py-2">
                  <div className="text-[10px] text-[var(--ink-3)]">{stat.label}</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[var(--ink)]">{stat.val}</div>
                </div>
              ))}
            </div>

            {result?.collection_id && result.collection_name && (
              <div className="text-[11px] text-[var(--ink-2)]">
                {wt('resultAssignedNote', { folder: result.collection_name, count: result.assigned_count ?? result.imported })}
              </div>
            )}

            {sampleItems.length > 0 ? (
              <div className="space-y-1.5" data-testid="import-wizard-sample-list">
                <div className="flex items-center justify-between text-[10.5px] text-[var(--ink-3)]">
                  <span>{wt('sampleTitlesLabel', { shown: sampleItems.length, total: activeSummary.scanned })}</span>
                  {!result && activeSummary.skipped > 0 && <span className="font-mono">{wt('skippedMeta', { count: activeSummary.skipped })}</span>}
                </div>
                <ul className="max-h-28 space-y-1 overflow-y-auto rounded-[var(--radius-control-sm)] bg-[var(--bg-well)] p-2">
                  {sampleItems.map((item, idx) => (
                    <li key={`${item.title}-${idx}`} className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="truncate text-[var(--ink)]">{item.title}</span>
                      <span className="flex shrink-0 items-center gap-1 text-[10px] text-[var(--ink-3)]">
                        {item.folder && <span className="rounded bg-[var(--bg-well)] px-1.5 py-0.5">{item.folder}</span>}
                        {item.duplicate && <span className="rounded bg-[var(--signal-bg)] px-1.5 py-0.5 text-[var(--signal)]">{wt('duplicateBadge')}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="text-[11px] text-[var(--ink-3)]">{wt('sampleEmpty')}</p>
            )}

            {activeSummary.skipped_types && (
              <p className="text-[11px] text-[var(--ink-3)]">
                {formatCopy(locale).skipped} · {Object.entries(activeSummary.skipped_types).map(([ext, n]) => ext + ' × ' + n).join(' · ')}
              </p>
            )}
            {activeSummary.errors && activeSummary.errors.length > 0 && (
              <p className="text-[11px] text-[var(--danger)]">{wt('errorsCount', { count: activeSummary.errors.length })}</p>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
          {result?.collection_id ? (
            <Button size="sm" variant="secondary" data-testid="import-wizard-jump-folder-btn" onClick={handleJumpToFolder}>
              <span>{wt('jumpToFolderBtn')}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          ) : (
            <Button size="sm" variant="ghost" onClick={onClose}>{result ? wt('doneBtn') : wt('cancelBtn')}</Button>
          )}
          <div className="flex items-center gap-2">
            {result ? (
              <Button size="sm" variant="primary" data-testid="import-wizard-done-btn" onClick={onClose}>{wt('doneBtn')}</Button>
            ) : (
              <>
                <Button size="sm" variant="secondary" data-testid="import-wizard-preview-btn" disabled={busyMode !== null} onClick={() => void executeImport(true)}>
                  {busyMode === 'preview' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                  <span>{busyMode === 'preview' ? wt('previewingBtn') : wt('previewBtn')}</span>
                </Button>
                <Button size="sm" variant="primary" data-testid="import-wizard-confirm-btn" disabled={busyMode !== null} onClick={() => void executeImport(false)}>
                  {busyMode === 'import' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                  <span>{busyMode === 'import' ? wt('importingBtn') : wt('confirmBtn')}</span>
                </Button>
              </>
            )}
          </div>
        </div>
      </div>
    </Modal>
  )
}
