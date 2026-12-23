import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Eye, Globe, ShieldCheck, Zap, type LucideIcon } from 'lucide-react'
import { acpQueryKeys, updateAcpAgent, type AcpAgentDTO, type AcpSandboxMode } from '../../api/endpoints/acp'
import { formatActionError } from '../../api/errorMessage'
import { useI18n, type TranslationKey } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { permissionLabelKey, permissionNoteKey } from './agentLabels'

/** The placeholder agent has no server row, so its choice is kept in this browser. */
const BYOK_SANDBOX_KEY = 'weft-byok-sandbox-mode'

function readByokSandbox(): 'workspace_write' | 'confirm_all' {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(BYOK_SANDBOX_KEY) === 'confirm_all' ? 'confirm_all' : 'workspace_write'
  } catch { return 'workspace_write' }
}

/** A click switches between review and collaboration. Read-only is only chosen in agent settings. */
const NEXT_MODE = {
  read_only: 'confirm_all',
  confirm_all: 'workspace_write',
  workspace_write: 'confirm_all',
} as const

/** How the control looks. Its word comes from `permissionLabelKey`, shared with the agent list. */
interface BarView {
  icon: LucideIcon
  className: string
}

interface ModeView extends BarView {
  /** Hover text for the built-in agent, and for a tool Weft launches or connects to. */
  builtinHint: TranslationKey
  externalHint: TranslationKey
}

const MUTED = 'text-[var(--ink-2)] hover:text-[var(--ink)]'
const MODES: Record<AcpSandboxMode, ModeView> = {
  read_only: { icon: Eye, className: MUTED, builtinHint: 'permission.hintReadOnly', externalHint: 'permission.hintReadOnly' },
  confirm_all: { icon: ShieldCheck, className: 'text-[var(--ok)]', builtinHint: 'permission.hintReview', externalHint: 'permission.hintReviewExternal' },
  workspace_write: { icon: Zap, className: MUTED, builtinHint: 'permission.hintCollab', externalHint: 'permission.hintCollabExternal' },
}

/** Where the setting has no effect the bar must not repeat it: it says that instead, and a press only explains. */
const NO_EFFECT: Record<'unsupported' | 'remote_policy', BarView> = {
  unsupported: { icon: AlertTriangle, className: 'text-[var(--star)]' },
  remote_policy: { icon: Globe, className: MUTED },
}

interface AgentPermissionToggleProps {
  agent: AcpAgentDTO
  isRunning: boolean
  daemonReadonly: boolean
}

export function AgentPermissionToggle({ agent, isRunning, daemonReadonly }: AgentPermissionToggleProps) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const [saving, setSaving] = useState(false)
  const [byokSandbox, setByokSandbox] = useState(readByokSandbox)

  // Hidden during a run, but still mounted so its state survives it.
  if (isRunning) return null

  const isPlaceholder = agent.id === 'weft-byok'
  const stored = isPlaceholder ? byokSandbox : agent.sandbox_mode
  const mode: AcpSandboxMode = stored === 'confirm_all' || stored === 'workspace_write' ? stored : 'read_only'
  const nextMode = NEXT_MODE[mode]
  const support = agent.permission_support
  const noEffect = support === 'unsupported' || support === 'remote_policy' ? NO_EFFECT[support] : undefined
  const view = noEffect ?? MODES[mode]
  const Icon = view.icon
  const label = t(permissionLabelKey(mode, support))
  const external = agent.kind !== 'byok'
  const noteKey = permissionNoteKey(support)
  const note = noteKey ? t(noteKey) : undefined
  // Where Weft does not enforce the setting itself, the hover text says so instead of promising a behaviour.
  const hint = noEffect ? note
    : note ? t('permission.hintNote', { mode: label, note, next: t(permissionLabelKey(nextMode, support)) })
      : t(external ? MODES[mode].externalHint : MODES[mode].builtinHint)

  const handleClick = async () => {
    // Nothing to change, so this also works on a read-only daemon. A phone has no hover text to read.
    if (noEffect) {
      pushToast({ tone: 'info', title: label, description: note })
      return
    }
    if (daemonReadonly || saving) return
    const title = nextMode === 'workspace_write'
      ? t('permission.toastCollab')
      : note
        ? t('permission.toastReviewPlain')
        : t(external ? 'permission.toastReviewExternal' : 'permission.toastReview')
    const toast = { tone: 'success' as const, title, description: note }

    if (isPlaceholder) {
      setByokSandbox(nextMode)
      try { if (typeof localStorage !== 'undefined') localStorage.setItem(BYOK_SANDBOX_KEY, nextMode) } catch { /* ignore */ }
      pushToast(toast)
      return
    }

    setSaving(true)
    try {
      await updateAcpAgent(agent.id, { sandbox_mode: nextMode })
      void qc.invalidateQueries({ queryKey: acpQueryKeys.agents })
      pushToast(toast)
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    } finally {
      setSaving(false)
    }
  }

  return (
    <button
      type="button"
      data-testid="agent-trust-mode-toggle"
      aria-label={noEffect && note ? t('permission.nameNote', { mode: label, note }) : t('permission.name', { mode: label })}
      disabled={!noEffect && (daemonReadonly || saving)}
      onClick={() => void handleClick()}
      title={hint}
      className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-[var(--radius-control-sm)] px-1.5 text-[11px] font-medium hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-50 ${view.className}`}
    >
      <Icon className="h-3 w-3" />
      <span>{label}</span>
    </button>
  )
}
