import { AtSign, Slash, X } from 'lucide-react'
import type { AssetDTO } from '../../api/types.gen'
import { useI18n } from '../../i18n'

export interface FloatingSkillOption {
  slug: string
  name: string
  description: string
}

export interface AttachedAsset {
  id: string
  title: string
}

interface SlashSkillMenuProps {
  options: readonly FloatingSkillOption[]
  activeIndex: number
  onHover: (idx: number) => void
  onSelect: (slug: string) => void
}

export function SlashSkillMenu({
  options,
  activeIndex,
  onHover,
  onSelect,
}: SlashSkillMenuProps) {
  const { t } = useI18n()
  return (
    <div
      data-testid="floating-slash-menu"
      role="listbox"
      className="weft-popover absolute bottom-full left-0 right-0 z-50 mb-2 rounded-[8px] border border-[var(--line)] p-1.5 text-xs"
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
            className={`flex w-full items-center justify-between gap-2 rounded-[5px] px-2 py-1.5 text-left cursor-pointer ${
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

interface MentionAssetMenuProps {
  options: readonly AssetDTO[]
  activeIndex: number
  onHover: (idx: number) => void
  onSelect: (asset: AttachedAsset) => void
}

export function MentionAssetMenu({
  options,
  activeIndex,
  onHover,
  onSelect,
}: MentionAssetMenuProps) {
  const { t } = useI18n()
  return (
    <div
      data-testid="floating-mention-menu"
      role="listbox"
      className="weft-popover absolute bottom-full left-0 right-0 z-50 mb-2 rounded-[8px] border border-[var(--line)] p-1.5 text-xs"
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
            className={`flex w-full items-center justify-between gap-2 rounded-[5px] px-2 py-1.5 text-left cursor-pointer ${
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

interface FloatingContextStripProps {
  contextDismissed: boolean
  contextLabel: string
  selectedSkillSlug: string | null
  attachedAssets: readonly AttachedAsset[]
  onDismissContext: () => void
  onClearSkill: () => void
  onRemoveAsset: (id: string) => void
  onClose: () => void
}

export function FloatingContextStrip({
  contextDismissed,
  contextLabel,
  selectedSkillSlug,
  attachedAssets,
  onDismissContext,
  onClearSkill,
  onRemoveAsset,
  onClose,
}: FloatingContextStripProps) {
  const { t } = useI18n()
  return (
    <div className="mb-1.5 flex items-center justify-between gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        {!contextDismissed && (
          <span
            data-testid="floating-context-pill"
            className="inline-flex max-w-[240px] items-center gap-1 rounded-[4px] border border-[var(--line)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[10px] text-[var(--ink-2)]"
          >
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
            className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--signal-border)] bg-[var(--signal-bg)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--signal)]"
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
            className="inline-flex max-w-[160px] items-center gap-1 rounded-[4px] border border-[var(--line)] bg-[var(--bg-well)] px-1.5 py-0.5 text-[10px] text-[var(--ink)]"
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
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[4px] text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
      >
        <X className="h-3 w-3" />
      </button>
    </div>
  )
}
