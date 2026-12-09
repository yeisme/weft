import type { ReactNode } from 'react'
import { ArrowUp, AtSign, Loader2, Slash, X } from 'lucide-react'
import type { AcpAgentDTO } from '../../api/endpoints/acp'
import type { AssetDTO } from '../../api/types.gen'
import { EdgeDockIcon, HeadlessTermIcon } from '../../components/icons/WeftIcons'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'
import { formatAgentKind } from './agentLabels'
import {
  MiniAssetThumb,
  renderIntentIcon,
  type ContextualIntentChip,
} from './FloatingAgentIslandParts'

export interface FloatingSkillOption {
  slug: string
  name: string
  description: string
}

export interface AttachedAsset {
  id: string
  title: string
}

export function SlashSkillMenu({
  options,
  activeIndex,
  onHover,
  onSelect,
}: {
  options: readonly FloatingSkillOption[]
  activeIndex: number
  onHover: (idx: number) => void
  onSelect: (slug: string) => void
}) {
  const { t } = useI18n()
  return (
    <div
      data-testid="floating-slash-menu"
      role="listbox"
      className="absolute bottom-full left-0 right-0 z-[80] border border-[var(--line-strong)] bg-[var(--bg-surface)] shadow-[var(--shadow-float)] mb-2 rounded-[14px] p-1.5 text-xs"
    >
      <div className="mb-1 flex items-center gap-1 px-2 text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]">
        <Slash className="h-3 w-3" />
        <span>{t('agentBar.slashSkillsTitle')}</span>
      </div>
      {options.length === 0 ? (
        <div className="px-2 py-2 text-[11px] text-[var(--ink-3)]">{t('agentBar.noMatches')}</div>
      ) : (
        options.map((skill, idx) => (
          <button
            key={skill.slug}
            type="button"
            role="option"
            aria-selected={idx === activeIndex}
            data-testid={`slash-skill-${skill.slug}`}
            onMouseEnter={() => onHover(idx)}
            onClick={() => onSelect(skill.slug)}
            className={`flex w-full items-center justify-between gap-2 rounded-[9px] px-2.5 py-1.5 text-left cursor-pointer ${
              idx === activeIndex
                ? 'bg-[var(--bg-active)] text-[var(--ink)]'
                : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <div className="min-w-0">
              <div className="truncate font-medium text-[var(--ink)]">{skill.name}</div>
              {skill.description && (
                <div className="truncate text-[10px] text-[var(--ink-3)]">{skill.description}</div>
              )}
            </div>
            <span className="shrink-0 font-mono text-[10px] text-[var(--ink-3)]">
              /{skill.slug}
            </span>
          </button>
        ))
      )}
    </div>
  )
}

export function MentionAssetMenu({
  options,
  activeIndex,
  onHover,
  onSelect,
}: {
  options: readonly AssetDTO[]
  activeIndex: number
  onHover: (idx: number) => void
  onSelect: (asset: AttachedAsset) => void
}) {
  const { t } = useI18n()
  return (
    <div
      data-testid="floating-mention-menu"
      role="listbox"
      className="absolute bottom-full left-0 right-0 z-[80] border border-[var(--line-strong)] bg-[var(--bg-surface)] shadow-[var(--shadow-float)] mb-2 rounded-[14px] p-1.5 text-xs"
    >
      <div className="mb-1 flex items-center gap-1 px-2 text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]">
        <AtSign className="h-3 w-3" />
        <span>{t('agentBar.mentionAssetsTitle')}</span>
      </div>
      {options.length === 0 ? (
        <div className="px-2 py-2 text-[11px] text-[var(--ink-3)]">{t('agentBar.noMatches')}</div>
      ) : (
        options.map((asset, idx) => (
          <button
            key={asset.id}
            type="button"
            role="option"
            aria-selected={idx === activeIndex}
            data-testid={`mention-asset-${asset.id}`}
            onMouseEnter={() => onHover(idx)}
            onClick={() => onSelect({ id: asset.id, title: asset.title || asset.id })}
            className={`flex w-full items-center justify-between gap-2 rounded-[9px] px-2.5 py-1.5 text-left cursor-pointer ${
              idx === activeIndex
                ? 'bg-[var(--bg-active)] text-[var(--ink)]'
                : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <span className="truncate font-medium text-[var(--ink)]">
              {asset.title || asset.id}
            </span>
            <span className="shrink-0 font-mono text-[10px] text-[var(--ink-3)]">{asset.id}</span>
          </button>
        ))
      )}
    </div>
  )
}

export function FloatingContextStrip({
  contextDismissed,
  contextLabel,
  contextThumbUrl,
  selectedSkillSlug,
  attachedAssets,
  intents,
  disabled,
  onDismissContext,
  onClearSkill,
  onRemoveAsset,
  onTriggerIntent,
  onClose,
}: {
  contextDismissed: boolean
  contextLabel: string
  contextThumbUrl?: string
  selectedSkillSlug: string | null
  attachedAssets: readonly AttachedAsset[]
  intents: readonly ContextualIntentChip[]
  disabled: boolean
  onDismissContext: () => void
  onClearSkill: () => void
  onRemoveAsset: (id: string) => void
  onTriggerIntent: (intent: ContextualIntentChip) => void
  onClose: () => void
}) {
  const { t } = useI18n()
  return (
    <div className="mb-2 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          {!contextDismissed && (
            <span
              data-testid="floating-context-pill"
              className="inline-flex max-w-[260px] items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink)]"
            >
              <MiniAssetThumb src={contextThumbUrl} alt={contextLabel} />
              <span className="truncate">{contextLabel}</span>
              <button
                type="button"
                aria-label={t('agentBar.clearContext')}
                onClick={onDismissContext}
                className="text-[var(--ink-3)] hover:text-[var(--ink)] cursor-pointer"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            </span>
          )}
          {selectedSkillSlug && (
            <span
              data-testid="floating-selected-skill"
              className="inline-flex items-center gap-1 rounded-full border border-[var(--signal-border)] bg-[var(--signal-bg)] px-2 py-0.5 font-mono text-[10px] text-[var(--signal)]"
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
          {attachedAssets.map((asset) => (
            <span
              key={asset.id}
              className="inline-flex max-w-[160px] items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-well)] px-2 py-0.5 text-[10px] text-[var(--ink)]"
            >
              <span className="truncate">@{asset.title}</span>
              <button
                type="button"
                aria-label={t('common.remove')}
                onClick={() => onRemoveAsset(asset.id)}
                className="text-[var(--ink-3)] hover:text-[var(--ink)] cursor-pointer"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            </span>
          ))}
        </div>
        <button
          type="button"
          aria-label={t('common.close')}
          onClick={onClose}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {intents.map((intent) => (
          <button
            key={intent.id}
            type="button"
            disabled={disabled}
            data-testid={`floating-intent-${intent.id}`}
            onClick={() => onTriggerIntent(intent)}
            className="inline-flex h-6 items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-surface)]/85 px-2.5 text-[11px] font-medium text-[var(--ink-2)] transition-all hover:border-[var(--line-strong)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink)] active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
          >
            {renderIntentIcon(intent.icon)}
            <span>{intent.label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

export function FloatingComposerFooter({
  currentAgent,
  enabledAgents,
  agentIcon,
  headlessMode,
  submitting,
  canSend,
  onSelectAgent,
  onToggleHeadless,
  onOpenDrawer,
  onSend,
}: {
  currentAgent: AcpAgentDTO | undefined
  enabledAgents: readonly AcpAgentDTO[]
  agentIcon: ReactNode
  headlessMode: boolean
  submitting: boolean
  canSend: boolean
  onSelectAgent: (id: string) => void
  onToggleHeadless: () => void
  onOpenDrawer: () => void
  onSend: () => void
}) {
  const { t } = useI18n()
  return (
    <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-[var(--line)] pt-2">
      <div className="flex min-w-0 items-center gap-1.5">
        <CustomSelect
          value={currentAgent?.id ?? 'weft-byok'}
          onChange={onSelectAgent}
          placement="top"
          variant="compact"
          ariaLabel={t('agentBar.pickAgent')}
          dataTestId="floating-agent-selector"
          className="w-40"
          leadingIcon={agentIcon}
          options={enabledAgents.map((a) => ({
            value: a.id,
            label: a.name,
            badge: formatAgentKind(a.kind, t),
          }))}
        />
        <button
          type="button"
          aria-pressed={headlessMode}
          onClick={onToggleHeadless}
          className={`inline-flex h-7 items-center gap-1 rounded-[9px] border px-2.5 text-[11px] transition-colors cursor-pointer ${
            headlessMode
              ? 'border-[var(--signal-border)] bg-[var(--signal-bg)] font-medium text-[var(--signal)]'
              : 'border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-2)] hover:text-[var(--ink)]'
          }`}
        >
          <HeadlessTermIcon size={12} />
          <span>{t('agentBar.backgroundRun')}</span>
        </button>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          title={t('agentBar.openDrawer')}
          aria-label={t('agentBar.openDrawer')}
          onClick={onOpenDrawer}
          className="flex h-7 w-7 items-center justify-center rounded-[9px] border border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer"
        >
          <EdgeDockIcon size={13} />
        </button>
        <button
          type="button"
          data-testid="floating-agent-send"
          disabled={!canSend}
          onClick={onSend}
          className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--accent)] px-3 text-xs font-medium text-[var(--accent-fg)] shadow-xs transition-all hover:opacity-90 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
        >
          {submitting ? <Loader2 className="h-3 w-3 animate-spin" /> : <ArrowUp className="h-3 w-3" />}
          <span>{submitting ? t('agentBar.sending') : t('agentBar.send')}</span>
        </button>
      </div>
    </div>
  )
}
