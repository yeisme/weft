import { useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Terminal,
  Trash2,
} from 'lucide-react'
import { applyCommands } from '../../api/endpoints/solutions'
import type {
  AuthoringCommandDTO,
  ContractViewDTO,
  SolutionKeyDTO,
} from '../../api/types.gen'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { useUIStore } from '../../state/ui'
import {
  buildContractInputRemoveCommand,
  buildContractInputSetCommand,
  buildContractRefreshCommand,
  createEmptyInputDraft,
  isSensitiveSpec,
  toInputDraft,
  type ContractInputDraft,
} from './contractHelpers'
import { ContractInputEditor } from './ContractInputEditor'

interface ContractPanelProps {
  solutionKey: SolutionKeyDTO
  solutionEtag: string
  roleName: string
  locale: string
  contract?: ContractViewDTO
  focusedField?: string
  readOnly?: boolean
  onApplied: () => void
}

export function ContractPanel({
  solutionKey,
  solutionEtag,
  roleName,
  locale,
  contract,
  focusedField,
  readOnly = false,
  onApplied,
}: ContractPanelProps) {
  const pushToast = useUIStore((s) => s.pushToast)
  const upsertJob = useUIStore((s) => s.upsertJob)

  const [editingDraft, setEditingDraft] = useState<ContractInputDraft | null>(() => {
    if (!focusedField) return null
    const existing = contract?.inputs.find((i) => i.name === focusedField)
    return existing ? toInputDraft(existing) : createEmptyInputDraft(focusedField)
  })
  const [editingIsNew, setEditingIsNew] = useState<boolean>(() => {
    if (!focusedField) return false
    return !contract?.inputs.some((i) => i.name === focusedField)
  })
  const [stagedCommands, setStagedCommands] = useState<AuthoringCommandDTO[]>([])
  const [argvPreview, setArgvPreview] = useState<string[][] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const stageCommand = (cmd: AuthoringCommandDTO) => {
    setStagedCommands((prev) => [...prev, cmd])
    setArgvPreview(null)
    setError('')
  }

  const handleStageDraft = () => {
    if (!editingDraft) return
    stageCommand(buildContractInputSetCommand(roleName, locale, editingDraft))
    setEditingDraft(null)
  }

  const handleDryRun = async () => {
    if (stagedCommands.length === 0) return
    setBusy(true)
    setError('')
    try {
      const res = await applyCommands(
        solutionKey.repo,
        solutionKey.package,
        solutionKey.id,
        { commands: stagedCommands, dry_run: true },
      )
      setArgvPreview(res.argv_preview ?? [])
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const handleApply = async () => {
    if (stagedCommands.length === 0) return
    setBusy(true)
    setError('')
    try {
      const res = await applyCommands(
        solutionKey.repo,
        solutionKey.package,
        solutionKey.id,
        { commands: stagedCommands, dry_run: false },
        solutionEtag,
      )
      if (res.job) upsertJob(res.job)
      setStagedCommands([])
      setArgvPreview(null)
      pushToast({
        tone: 'success',
        title: 'Contract commands applied via template-registry',
      })
      onApplied()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const handleRefreshDigest = () => {
    stageCommand(buildContractRefreshCommand(roleName, locale))
  }

  const inputs = contract?.inputs ?? []

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--bg-canvas)]">
      {/* Contract Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-panel)] px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-[var(--text-primary)]">
            Contract Builder
          </span>
          <Badge tone="neutral" className="font-mono">
            {roleName}.{locale}
          </Badge>
          {contract ? (
            <Badge tone={contract.digest_fresh ? 'emerald' : 'amber'}>
              {contract.digest_fresh ? (
                <CheckCircle2 className="h-3 w-3" />
              ) : (
                <AlertTriangle className="h-3 w-3" />
              )}
              {contract.digest_fresh ? 'Template digest fresh' : 'Template digest stale'}
            </Badge>
          ) : (
            <Badge tone="amber">No contract initialized</Badge>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {contract && !contract.digest_fresh && (
            <Button variant="secondary" size="xs" disabled={readOnly} onClick={handleRefreshDigest}>
              <RefreshCw className="h-3 w-3" />
              Stage Refresh
            </Button>
          )}
          <Button
            variant="primary"
            size="xs"
            disabled={readOnly}
            onClick={() => {
              setEditingDraft(createEmptyInputDraft())
              setEditingIsNew(true)
            }}
          >
            <Plus className="h-3 w-3" />
            Add Input
          </Button>
        </div>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {error && (
          <div className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger)]">
            {error}
          </div>
        )}

        {editingDraft && (
          <ContractInputEditor
            draft={editingDraft}
            isNew={editingIsNew}
            disabled={readOnly}
            onChange={setEditingDraft}
            onStageCommand={handleStageDraft}
            onCancel={() => setEditingDraft(null)}
          />
        )}

        {/* Declared Inputs List */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
            <span className="font-semibold uppercase tracking-wider">
              Declared Inputs ({inputs.length})
            </span>
            {contract?.rel_path && <span className="font-mono">{contract.rel_path}</span>}
          </div>

          {inputs.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--border-strong)] p-6 text-center text-xs text-[var(--text-muted)]">
              No inputs declared for {roleName} ({locale}). Add an input or use Consistency quick-add.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-hairline)] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-panel)]">
              {inputs.map((inp) => {
                const sensitive = isSensitiveSpec(inp)
                const isFocused = focusedField === inp.name
                return (
                  <div
                    key={inp.name}
                    className={`flex items-start justify-between gap-3 px-3.5 py-2.5 text-xs ${
                      isFocused ? 'bg-[var(--bg-active)]' : ''
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono font-semibold text-[var(--text-primary)]">
                          {inp.name}
                        </span>
                        <Badge tone="neutral" className="font-mono">
                          {inp.type}
                        </Badge>
                        {inp.required && <Badge tone="amber">required</Badge>}
                        {sensitive && <Badge tone="danger">sensitive</Badge>}
                        {inp.enum && inp.enum.length > 0 && (
                          <span className="font-mono text-[10px] text-[var(--text-muted)]">
                            [{inp.enum.join(' | ')}]
                          </span>
                        )}
                      </div>
                      {(inp.labels?.en || inp.descriptions?.en) && (
                        <div className="text-[11px] text-[var(--text-secondary)]">
                          {inp.labels?.en && <span className="font-medium">{inp.labels.en}</span>}
                          {inp.labels?.en && inp.descriptions?.en && ' — '}
                          {inp.descriptions?.en}
                        </div>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        variant="ghost"
                        size="xs"
                        disabled={readOnly}
                        onClick={() => {
                          setEditingDraft(toInputDraft(inp))
                          setEditingIsNew(false)
                        }}
                        aria-label={`Edit ${inp.name}`}
                      >
                        <Pencil className="h-3 w-3" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="xs"
                        disabled={readOnly}
                        onClick={() =>
                          stageCommand(buildContractInputRemoveCommand(roleName, locale, inp.name))
                        }
                        aria-label={`Remove ${inp.name}`}
                      >
                        <Trash2 className="h-3 w-3 text-[var(--danger)]" />
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Staged Authoring Commands & Dry-Run Argv Preview */}
        {stagedCommands.length > 0 && (
          <div className="space-y-2.5 rounded-lg border border-[var(--info-border)] bg-[var(--bg-panel)] p-3.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                <Terminal className="h-3.5 w-3.5 text-[var(--info)]" />
                Staged Authoring Commands ({stagedCommands.length})
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    setStagedCommands([])
                    setArgvPreview(null)
                  }}
                >
                  Clear
                </Button>
                <Button variant="secondary" size="xs" disabled={busy} onClick={() => void handleDryRun()}>
                  <Eye className="h-3 w-3" />
                  Dry-Run Argv
                </Button>
                <Button
                  variant="primary"
                  size="xs"
                  disabled={busy || readOnly}
                  onClick={() => void handleApply()}
                >
                  <Play className="h-3 w-3" />
                  Apply ({stagedCommands.length})
                </Button>
              </div>
            </div>

            <ul className="space-y-1">
              {stagedCommands.map((cmd, idx) => (
                <li
                  key={`${cmd.op}-${idx}`}
                  className="flex items-center justify-between rounded bg-[var(--bg-canvas)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-secondary)]"
                >
                  <span className="truncate">
                    {cmd.op} {JSON.stringify(cmd.args ?? {})}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setStagedCommands((prev) => prev.filter((_, i) => i !== idx))
                      setArgvPreview(null)
                    }}
                    className="ml-2 text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>

            {argvPreview && (
              <div className="space-y-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--emerald)]">
                  Dry-Run CLI Argv Preview (zero disk mutation)
                </div>
                {argvPreview.map((argv, i) => (
                  <pre
                    key={i}
                    className="overflow-x-auto font-mono text-[11px] text-[var(--text-primary)]"
                  >
                    $ {argv.join(' ')}
                  </pre>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
