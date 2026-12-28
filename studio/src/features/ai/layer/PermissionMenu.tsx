import { useCallback, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, ChevronDown, Eye, Globe, Hand, TriangleAlert, Zap, type LucideIcon } from 'lucide-react'
import { acpQueryKeys, updateAcpAgent, type AcpAgentDTO, type AcpSandboxMode } from '../../../api/endpoints/acp'
import { formatActionError } from '../../../api/errorMessage'
import { Popover } from '../../../components/ui/Popover'
import { useI18n } from '../../../i18n'
import { useUIStore } from '../../../state/ui'
import { agentName, permissionLabelKey, permissionNoteKey } from '../agentLabels'

interface Level { mode: AcpSandboxMode; Icon: LucideIcon; name: [string, string]; own: [string, string]; other: [string, string] }

/** `own` is what Weft keeps for its built-in Agent, `other` what it can promise for a tool it only starts. */
export const LEVELS: readonly Level[] = [
  { mode: 'read_only', Icon: Eye, name: ['只看不改', 'Look only'], own: ['能看能答，什么都不动', 'Reads and answers, changes nothing'], other: ['能看能答，什么都不动', 'Reads and answers, changes nothing'] },
  { mode: 'confirm_all', Icon: Hand, name: ['先问我', 'Ask first'], own: ['要改什么先列给你看，点了才改', 'Shows each change and waits for your click'], other: ['只读运行，把想改的写成建议', 'Runs read-only and suggests its changes'] },
  { mode: 'workspace_write', Icon: Zap, name: ['放手做', 'Go ahead'], own: ['直接改，每一步都能撤销', 'Changes things directly, each step can be undone'], other: ['直接改工作目录里的文件', 'Changes files in its folder directly'] },
]

export const levelName = (mode: AcpSandboxMode | undefined, zh: boolean) => (LEVELS.find((level) => level.mode === mode) ?? LEVELS[0]).name[zh ? 0 : 1]

/** How much this Agent may do by itself. Where Weft cannot hold it to that, it says so instead of offering a choice. */
export function PermissionMenu({ agent, disabled }: { agent: AcpAgentDTO; disabled?: boolean }) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const anchor = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  const save = useMutation({
    mutationFn: (mode: AcpSandboxMode) => updateAcpAgent(agent.id, { sandbox_mode: mode }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: acpQueryKeys.agents }); setOpen(false); anchor.current?.focus() },
    onError: (err) => useUIStore.getState().pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) }),
  })
  const support = agent.permission_support
  const loose = support === 'unsupported' || support === 'remote_policy'
  const level = LEVELS.find((item) => item.mode === agent.sandbox_mode) ?? LEVELS[0]
  const Icon = support === 'unsupported' ? TriangleAlert : support === 'remote_policy' ? Globe : level.Icon
  const name = loose ? t(permissionLabelKey(agent.sandbox_mode, support)) : level.name[zh ? 0 : 1]
  const noteKey = permissionNoteKey(support)
  const note = noteKey && t(noteKey)
  return (
    <>
      <button ref={anchor} type="button" className="weft-tool agent-permission" data-testid="agent-trust-mode-toggle" data-loose={support === 'unsupported' || undefined}
        aria-haspopup="menu" aria-expanded={open} aria-label={zh ? `权限：${name}` : `Permission: ${name}`} title={zh ? `权限：${name}` : `Permission: ${name}`} onClick={() => setOpen(!open)}>
        <Icon size={15} /><span>{name}</span><ChevronDown size={13} />
      </button>
      <Popover open={open} anchorRef={anchor} onClose={close} name="agent-permission" label={zh ? '它可以做到哪一步' : 'How far it may go'} role={loose ? 'dialog' : 'menu'} align="end" side="top" width={300} testId="agent-permission-menu" className="p-1.5">
        {loose ? <p className="agent-permission-note">{note}</p> : (
          <>
            {LEVELS.map((item) => {
              const chosen = item.mode === level.mode
              return (
                <button key={item.mode} type="button" role="menuitemradio" aria-checked={chosen} className="agent-level" data-testid={`agent-permission-${item.mode}`}
                  disabled={disabled || save.isPending} onClick={() => (chosen ? close() : save.mutate(item.mode))}>
                  <item.Icon size={16} />
                  <span><b>{item.name[zh ? 0 : 1]}</b><em>{(agent.kind === 'byok' ? item.own : item.other)[zh ? 0 : 1]}</em></span>
                  {chosen && <Check size={16} />}
                </button>
              )
            })}
            <p className="agent-permission-note">{note ? `${note}。` : ''}{zh ? `和 ${agentName(agent)} 的每段对话都按这个来` : `Applies to every conversation with ${agentName(agent)}`}</p>
          </>
        )}
      </Popover>
    </>
  )
}
