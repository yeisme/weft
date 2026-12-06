import { useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, Plus, Trash2 } from 'lucide-react'
import { applyCommands } from '../../api/endpoints/solutions'
import type { ConsistencyDTO, ContractViewDTO, SolutionKeyDTO } from '../../api/types.gen'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import {
  buildContractInputRemoveCommand,
  buildContractInputSetCommand,
  createEmptyInputDraft,
} from './contractHelpers'
import { extractUniqueTokenNames } from './PromptEditor/model'

interface ConsistencyPanelProps {
  solutionKey: SolutionKeyDTO
  solutionEtag: string
  roleName: string
  locale: string
  promptText: string
  contract?: ContractViewDTO
  serverConsistency: ConsistencyDTO
  readOnly?: boolean
  onApplied: () => void
  onSelectField?: (name: string) => void
}

export function ConsistencyPanel({
  solutionKey,
  solutionEtag,
  roleName,
  locale: templateLocale,
  promptText,
  contract,
  serverConsistency,
  readOnly = false,
  onApplied,
  onSelectField,
}: ConsistencyPanelProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
  const pushToast = useUIStore((s) => s.pushToast)
  const [busyName, setBusyName] = useState<string | null>(null)

  const { undeclared, unused } = useMemo(() => {
    const declaredNames = new Set((contract?.inputs ?? []).map((i) => i.name))
    const usedNames = new Set(extractUniqueTokenNames(promptText))

    const missing = Array.from(usedNames).filter((name) => !declaredNames.has(name))
    const extra = Array.from(declaredNames).filter((name) => !usedNames.has(name))
    return { undeclared: missing, unused: extra }
  }, [contract?.inputs, promptText])

  const typeWarnings = serverConsistency.type_warnings ?? []

  const handleQuickAdd = async (name: string) => {
    setBusyName(`add:${name}`)
    try {
      const cmd = buildContractInputSetCommand(
        roleName,
        templateLocale,
        createEmptyInputDraft(name),
      )
      await applyCommands(
        solutionKey.repo,
        solutionKey.package,
        solutionKey.id,
        { commands: [cmd], dry_run: false },
        solutionEtag,
      )
      pushToast({
        tone: 'success',
        title: isZh ? `已声明参数 {{${name}}}` : `Declared input "{{${name}}}"`,
      })
      onApplied()
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setBusyName(null)
    }
  }

  const handleQuickRemove = async (name: string) => {
    setBusyName(`rm:${name}`)
    try {
      const cmd = buildContractInputRemoveCommand(roleName, templateLocale, name)
      await applyCommands(
        solutionKey.repo,
        solutionKey.package,
        solutionKey.id,
        { commands: [cmd], dry_run: false },
        solutionEtag,
      )
      pushToast({
        tone: 'info',
        title: isZh ? `已移除未使用参数 ${name}` : `Removed unused input "${name}"`,
      })
      onApplied()
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setBusyName(null)
    }
  }

  const isClean = undeclared.length === 0 && unused.length === 0 && typeWarnings.length === 0

  return (
    <div className="space-y-3 border-b border-[var(--border-hairline)] p-4 text-xs">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-medium text-[var(--text-secondary)]">
          {t('consistency.title')}
        </span>
        {isClean ? (
          <Badge tone="emerald">
            <CheckCircle2 className="h-3 w-3" />
            {t('consistency.inSync')}
          </Badge>
        ) : (
          <Badge tone="amber">
            <AlertTriangle className="h-3 w-3" />
            {t('consistency.drift', {
              count: undeclared.length + unused.length + typeWarnings.length,
            })}
          </Badge>
        )}
      </div>

      {isClean && (
        <p className="text-[11px] text-[var(--text-muted)]">
          {t('consistency.cleanDesc', { scope: `${roleName}.${templateLocale}` })}
        </p>
      )}

      {undeclared.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-medium text-[var(--amber)]">
            {t('consistency.undeclared', { count: undeclared.length })}
          </div>
          {undeclared.map((name) => (
            <div
              key={name}
              className="flex items-center justify-between gap-2 rounded-xl bg-[var(--amber-bg)] px-3 py-1.5"
            >
              <button
                type="button"
                onClick={() => onSelectField?.(name)}
                className="truncate font-mono text-[11px] font-medium text-[var(--amber)] hover:underline cursor-pointer"
              >
                {`{{${name}}}`}
              </button>
              <Button
                variant="secondary"
                size="xs"
                disabled={readOnly || busyName !== null}
                onClick={() => void handleQuickAdd(name)}
              >
                <Plus className="h-3 w-3" />
                {busyName === `add:${name}`
                  ? t('consistency.adding')
                  : t('consistency.quickAdd')}
              </Button>
            </div>
          ))}
        </div>
      )}

      {unused.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-medium text-[var(--text-secondary)]">
            {t('consistency.unused', { count: unused.length })}
          </div>
          {unused.map((name) => (
            <div
              key={name}
              className="flex items-center justify-between gap-2 rounded-xl bg-[var(--bg-well)] px-3 py-1.5"
            >
              <button
                type="button"
                onClick={() => onSelectField?.(name)}
                className="truncate font-mono text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {name}
              </button>
              <Button
                variant="ghost"
                size="xs"
                disabled={readOnly || busyName !== null}
                onClick={() => void handleQuickRemove(name)}
              >
                <Trash2 className="h-3 w-3 text-[var(--danger)]" />
                {busyName === `rm:${name}`
                  ? t('consistency.removing')
                  : t('consistency.remove')}
              </Button>
            </div>
          ))}
        </div>
      )}

      {typeWarnings.length > 0 && (
        <div className="space-y-1">
          <div className="text-[11px] font-medium text-[var(--danger)]">
            {t('consistency.typeWarnings')}
          </div>
          {typeWarnings.map((warn) => (
            <div
              key={warn}
              className="rounded-xl bg-[var(--danger-bg)] px-3 py-2 text-[11px] text-[var(--danger)]"
            >
              {warn}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
