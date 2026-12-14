import type { ReactNode, RefObject } from 'react'
import { AtSign, Paperclip, Slash, X } from 'lucide-react'
import type { AcpAgentDTO } from '../../api/endpoints/acp'
import { EdgeDockIcon } from '../../components/icons/WeftIcons'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'
import { formatAgentKind } from './agentLabels'
import type { AttachedEntity } from './agentEntities'
import { AgentPromptLibrary } from './AgentPromptLibrary'
import { EntityPill, insertComposerTrigger } from './RichMentionComposer'

interface AgentComposerTopRailProps {
  textareaRef: RefObject<HTMLTextAreaElement | null>
  value: string
  onChange: (next: string) => void
  entities: AttachedEntity[]
  onEntities: (next: AttachedEntity[]) => void
  disabled?: boolean
  testIdPrefix: 'floating' | 'drawer'
  leadingIcon?: ReactNode
  contextSlot?: ReactNode
  selectedSkillSlug?: string | null
  onClearSkill?: () => void
  enabledAgents?: AcpAgentDTO[]
  currentAgentId?: string
  onSelectAgent?: (id: string) => void
  onOpenDrawer?: () => void
  compactCmdLabel?: boolean
  onTriggerReopen?: () => void
  onInsertPrompt: (text: string) => void
}

export function ComposerDropOverlay({
  visible,
  testId,
}: {
  visible: boolean
  testId: string
}) {
  const { locale } = useI18n()
  if (!visible) return null
  return (
    <div
      data-testid={testId}
      className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center gap-1.5 rounded-[inherit] border-2 border-[var(--signal)] bg-[var(--bg-surface)]/92 px-3 text-xs font-medium text-[var(--signal)] shadow-[var(--shadow-float)] backdrop-blur-xs"
    >
      <Paperclip className="h-3.5 w-3.5 shrink-0" />
      <span>{locale === 'zh-CN' ? '松开以附加到当前提问' : 'Drop to attach to this prompt'}</span>
    </div>
  )
}

/**
 * Shared top command & context rail for the two-tier Agent composer:
 * quick `@` / `/` triggers + active context/skill/entity pills on the left,
 * agent picker / prompt library / dock affordance on the right.
 */
export function AgentComposerTopRail({
  textareaRef,
  value,
  onChange,
  entities,
  onEntities,
  disabled = false,
  testIdPrefix,
  leadingIcon,
  contextSlot,
  selectedSkillSlug,
  onClearSkill,
  enabledAgents,
  currentAgentId,
  onSelectAgent,
  onOpenDrawer,
  compactCmdLabel = false,
  onTriggerReopen,
  onInsertPrompt,
}: AgentComposerTopRailProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'

  return (
    <div
      data-testid={`${testIdPrefix}-agent-top-rail`}
      className="flex flex-wrap items-center justify-between gap-1.5 border-b border-[var(--line)] pb-1.5"
    >
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
        {leadingIcon && <span className="flex shrink-0 items-center pr-0.5 text-[var(--ink)]">{leadingIcon}</span>}

        <button
          type="button"
          data-testid={`${testIdPrefix}-trigger-at`}
          data-agent-trigger-btn="true"
          disabled={disabled}
          title={t('agentBar.mentionTitle')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            insertComposerTrigger(textareaRef, value, onChange, '@')
            onTriggerReopen?.()
          }}
          className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-well)] px-2 text-[10.5px] font-medium text-[var(--ink-2)] transition-colors hover:border-[var(--line-strong)] hover:text-[var(--ink)] disabled:opacity-40 cursor-pointer"
        >
          <AtSign className="h-3 w-3 text-[var(--signal)]" />
          <span>{isZh ? '引用' : 'Mention'}</span>
        </button>

        <button
          type="button"
          data-testid={`${testIdPrefix}-trigger-slash`}
          data-agent-trigger-btn="true"
          disabled={disabled}
          title={t('agentBar.slashTitle')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            insertComposerTrigger(textareaRef, value, onChange, '/')
            onTriggerReopen?.()
          }}
          className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-well)] px-2 text-[10.5px] font-medium text-[var(--ink-2)] transition-colors hover:border-[var(--line-strong)] hover:text-[var(--ink)] disabled:opacity-40 cursor-pointer"
        >
          <Slash className="h-3 w-3 text-[var(--signal)]" />
          <span>{isZh ? '命令' : compactCmdLabel ? 'Cmd' : 'Command'}</span>
        </button>

        {contextSlot}

        {selectedSkillSlug && onClearSkill && (
          <span
            data-testid={`${testIdPrefix}-selected-skill`}
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--signal-border)] bg-[var(--signal-bg)] px-2 py-0.5 font-mono text-[10px] text-[var(--signal)]"
          >
            <span>/{selectedSkillSlug}</span>
            <button
              type="button"
              aria-label={t('common.remove')}
              onClick={onClearSkill}
              className="hover:opacity-70 cursor-pointer"
            >
              <X className="h-2.5 w-2.5" />
            </button>
          </span>
        )}

        {entities.map((item, index) => (
          <EntityPill
            key={`${item.kind}:${item.id}`}
            entity={item}
            onRemove={
              disabled ? undefined : () => onEntities(entities.filter((_, i) => i !== index))
            }
          />
        ))}
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {enabledAgents && enabledAgents.length > 1 && onSelectAgent && (
          <CustomSelect
            value={currentAgentId ?? 'weft-byok'}
            onChange={onSelectAgent}
            placement="top"
            menuClassName="!z-[80]"
            variant="compact"
            ariaLabel={t('agentBar.pickAgent')}
            dataTestId="floating-agent-selector"
            className="hidden w-32 sm:block"
            options={enabledAgents.map((a) => ({
              value: a.id,
              label: a.name,
              badge: formatAgentKind(a.kind, t),
            }))}
          />
        )}

        <AgentPromptLibrary
          currentInput={value}
          disabled={disabled}
          onInsert={onInsertPrompt}
        />

        {onOpenDrawer && (
          <button
            type="button"
            title={t('agentBar.openDrawer')}
            aria-label={t('agentBar.openDrawer')}
            onClick={onOpenDrawer}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--ink-3)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            <EdgeDockIcon size={13} />
          </button>
        )}
      </div>
    </div>
  )
}
