import { useState } from 'react'
import {
  AtSign,
  BarChart3,
  BookOpen,
  CheckSquare,
  Clock3,
  Code2,
  Compass,
  FileText,
  Film,
  FolderKanban,
  Globe,
  Hash,
  Image as ImageIcon,
  Languages,
  Layers,
  LayoutGrid,
  Music,
  RotateCcw,
  Slash,
  Sparkles,
  Tag,
  Workflow,
  Sigma,
} from 'lucide-react'
import { WeftIconDisplay } from '../../components/icons/IconPicker'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { type TranslatorFn } from '../../i18n'
import { SlashCommandPreview } from './SlashCommandPreview'
import {
  type AgentComposerTrigger,
  type AgentMentionItem,
  type AgentSlashIconKey,
  type AgentMentionTab,
  type AgentSlashItem,
} from './agentMentionData'

interface AgentMentionResultsProps {
  listId?: string
  trigger: AgentComposerTrigger
  t: TranslatorFn
  activeTab: AgentMentionTab
  onTabChange: (tab: AgentMentionTab) => void
  safeIndex: number
  mentionItems: AgentMentionItem[]
  mentionLoading: boolean
  mentionError: boolean
  retryMentions: () => void
  slashItems: AgentSlashItem[]
  recentIds?: string[]
  wide?: boolean
  skillsError: boolean
  retrySkills: () => void
  applyMention: (item: AgentMentionItem, trigger: AgentComposerTrigger) => void
  applySlash: (item: AgentSlashItem, trigger: AgentComposerTrigger) => void
  onHover: (index: number) => void
}

const SLASH_ICON_MAP: Record<AgentSlashIconKey, { icon: typeof FileText; tone: string }> = {
  summarize: { icon: FileText, tone: 'text-[var(--signal)]' },
  tag: { icon: Tag, tone: 'text-[var(--star)]' },
  translate: { icon: Languages, tone: 'text-[var(--ok)]' },
  canvas: { icon: LayoutGrid, tone: 'text-[var(--ink-2)]' },
  research: { icon: Compass, tone: 'text-[var(--signal)]' },
  'new-task': { icon: CheckSquare, tone: 'text-[var(--ok)]' },
  'new-topic': { icon: FolderKanban, tone: 'text-[var(--star)]' },
  undo: { icon: RotateCcw, tone: 'text-[var(--ink-2)]' },
  diagram: { icon: Workflow, tone: 'text-[var(--syn-fn)]' },
  chart: { icon: BarChart3, tone: 'text-[var(--signal)]' },
  math: { icon: Sigma, tone: 'text-[var(--star)]' },
  skill: { icon: Sparkles, tone: 'text-[var(--signal)]' },
}

export function renderSlashCommandIcon(item: AgentSlashItem) {
  if (item.customIcon) {
    return (
      <WeftIconDisplay
        icon={item.customIcon}
        fallback={<Sparkles className="h-3.5 w-3.5 text-[var(--signal)]" />}
        iconClassName="h-3.5 w-3.5 text-[var(--signal)]"
        emojiClassName="text-[13px] leading-none"
      />
    )
  }
  const spec = item.icon ? SLASH_ICON_MAP[item.icon] : undefined
  if (spec) {
    const Icon = spec.icon
    return <Icon aria-hidden="true" className={`h-3.5 w-3.5 ${spec.tone}`} />
  }
  return item.isSkill ? (
    <Sparkles aria-hidden="true" className="h-3.5 w-3.5 text-[var(--signal)]" />
  ) : (
    <Slash aria-hidden="true" className="h-3.5 w-3.5 text-[var(--ink-2)]" />
  )
}

export function renderEntityFallbackIcon(item: Pick<AgentMentionItem, 'kind' | 'mediaKind' | 'sourceType' | 'color'>) {
  if (item.kind === 'task') return <CheckSquare className="h-3.5 w-3.5 text-[var(--ok)]" />
  if (item.kind === 'topic') {
    return item.color ? (
      <span
        aria-hidden="true"
        className="h-3 w-3 rounded-full border border-black/10"
        style={{ backgroundColor: item.color }}
      />
    ) : (
      <FolderKanban className="h-3.5 w-3.5 text-[var(--star)]" />
    )
  }
  if (item.kind === 'module') return <Layers className="h-3.5 w-3.5 text-[var(--ink-2)]" />
  if (item.kind === 'project') return <BookOpen className="h-3.5 w-3.5 text-[var(--signal)]" />
  if (item.kind === 'tag') return <Hash className="h-3.5 w-3.5 text-[var(--ink-3)]" />

  switch (item.mediaKind) {
    case 'audio':
      return <Music className="h-3.5 w-3.5 text-[var(--signal)]" />
    case 'video':
      return <Film className="h-3.5 w-3.5 text-[var(--star)]" />
    case 'image':
      return <ImageIcon className="h-3.5 w-3.5 text-[var(--ok)]" />
    case 'interactive':
      return <Code2 className="h-3.5 w-3.5 text-[var(--syn-fn)]" />
    case 'document':
      return item.sourceType === 'web' ? (
        <Globe className="h-3.5 w-3.5 text-[var(--ink-2)]" />
      ) : (
        <FileText className="h-3.5 w-3.5 text-[var(--ink-2)]" />
      )
    default:
      return item.sourceType === 'web' ? (
        <Globe className="h-3.5 w-3.5 text-[var(--ink-2)]" />
      ) : (
        <FileText className="h-3.5 w-3.5 text-[var(--ink-2)]" />
      )
  }
}

function MentionVisual({ item }: { item: AgentMentionItem }) {
  const [imgFailed, setImgFailed] = useState(false)
  const canShowThumb =
    Boolean(item.thumbUrl) &&
    !imgFailed &&
    (item.mediaKind === 'image' || item.mediaKind === 'video' || !item.mediaKind)

  if (canShowThumb && item.mediaKind === 'image') {
    return (
      <img
        src={item.thumbUrl}
        alt=""
        loading="lazy"
        onError={() => setImgFailed(true)}
        className="h-6 w-6 shrink-0 rounded-[6px] border border-[var(--line)] object-cover"
      />
    )
  }

  return (
    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)]">
      {renderEntityFallbackIcon(item)}
    </span>
  )
}

export function AgentMentionResults({
  listId,
  trigger,
  t,
  activeTab,
  onTabChange,
  safeIndex,
  mentionItems,
  mentionLoading,
  mentionError,
  retryMentions,
  slashItems,
  recentIds = [],
  wide = false,
  skillsError,
  retrySkills,
  applyMention,
  applySlash,
  onHover,
}: AgentMentionResultsProps) {
  if (trigger.mode === 'mention') {
    return (
      <>
        <div className="mb-1.5 flex items-center gap-1 px-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-3)]">
          <AtSign className="h-3 w-3 text-[var(--signal)]" />
          <span>{t('agentBar.mentionTitle')}</span>
        </div>
        <div className="mb-1.5 overflow-x-auto pb-0.5">
          <SegmentedPill
            size="xs"
            value={activeTab}
            onChange={onTabChange}
            ariaLabel={t('agentBar.mentionTitle')}
            options={[
              { value: 'all', label: t('agentBar.mentionTabAll') },
              { value: 'asset', label: t('agentBar.mentionTabAsset') },
              { value: 'task', label: t('agentBar.mentionTabTask') },
              { value: 'topic', label: t('agentBar.mentionTabTopic') },
              { value: 'module', label: t('agentBar.mentionTabModule') },
              { value: 'project', label: t('agentBar.mentionTabProject') },
              { value: 'tag', label: t('agentBar.mentionTabTag') },
            ]}
          />
        </div>
        <div className="max-h-52 space-y-0.5 overflow-y-auto pr-0.5">
          {mentionError ? (
            <div
              data-testid="agent-mention-query-error"
              role="status"
              className="flex items-center gap-2 px-2 py-3 text-[11px] text-[var(--danger)]"
            >
              <span className="min-w-0 flex-1">{t('ai.dataUnavailable')}</span>
              <button
                type="button"
                className="cursor-pointer font-medium underline underline-offset-2"
                onClick={retryMentions}
              >
                {t('ai.retryData')}
              </button>
            </div>
          ) : mentionLoading && mentionItems.length === 0 ? (
            <div className="py-4 text-center text-[11px] text-[var(--ink-3)]">
              {t('common.loading')}
            </div>
          ) : mentionItems.length === 0 ? (
            <div className="py-4 text-center text-[11px] text-[var(--ink-3)]">
              {t('agentBar.noMatches')}
            </div>
          ) : (
            mentionItems.map((item, idx) => (
              <button
                key={`${item.kind}:${item.id}`}
                type="button"
                role="option"
                aria-selected={idx === safeIndex}
                data-testid={`agent-mention-option-${item.kind}-${item.id}`}
                onMouseMove={() => { if (idx !== safeIndex) onHover(idx) }}
                onClick={() => applyMention(item, trigger)}
                className={`flex w-full cursor-pointer items-center gap-2 rounded-[9px] px-2 py-1.5 text-left ${
                  idx === safeIndex
                    ? 'bg-[var(--bg-active)] text-[var(--ink)]'
                    : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <MentionVisual item={item} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-[var(--ink)]">{item.title}</span>
                  {item.subtitle && (
                    <span className="block truncate text-[10px] text-[var(--ink-3)]">
                      {item.subtitle}
                    </span>
                  )}
                </span>
              </button>
            ))
          )}
        </div>
      </>
    )
  }

  const activeSlashItem = slashItems[safeIndex]

  return (
    <div className={wide ? 'grid min-h-[60px] grid-cols-[1.15fr_0.85fr] gap-2' : 'flex min-h-[60px] flex-col'}>
      <div className="flex min-h-0 min-w-0 flex-col">
        <div className="mb-1.5 flex items-center gap-1 px-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-3)]">
          <Slash className="h-3 w-3 text-[var(--signal)]" />
          <span>{t('agentBar.slashTitle')}</span>
        </div>
        <div id={listId} role={listId ? "listbox" : undefined} aria-label={t('agentBar.slashTitle')} className="weft-command-list max-h-56 space-y-0.5 overflow-y-auto pr-0.5">
          {skillsError && (
            <div
              data-testid="agent-slash-query-error"
              role="status"
              className="mb-1 flex items-center gap-2 px-2 py-2 text-[11px] text-[var(--danger)]"
            >
              <span className="min-w-0 flex-1">{t('ai.dataUnavailable')}</span>
              <button
                type="button"
                className="cursor-pointer font-medium underline underline-offset-2"
                onClick={retrySkills}
              >
                {t('ai.retryData')}
              </button>
            </div>
          )}
          {slashItems.length === 0 ? (
            <div className="py-4 text-center text-[11px] text-[var(--ink-3)]">
              {t('agentBar.noMatches')}
            </div>
          ) : (
            slashItems.map((item, idx) => (
              <button
                key={item.id}
                id={listId ? `${listId}-${idx}` : undefined}
                tabIndex={listId ? -1 : undefined}
                type="button"
                role="option"
                aria-selected={idx === safeIndex}
                data-testid={`agent-slash-option-${item.id}`}
                data-recent={recentIds.includes(item.id) || undefined}
                title={item.description || item.label}
                onMouseMove={() => { if (idx !== safeIndex) onHover(idx) }}
                onClick={() => applySlash(item, trigger)}
                className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-[9px] px-2 py-1.5 text-left ${
                  idx === safeIndex
                    ? 'bg-[var(--bg-active)] text-[var(--ink)]'
                    : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)]">
                    {renderSlashCommandIcon(item)}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-[var(--ink)]">{item.label}</span>
                    {item.description && (
                      <span className="block truncate text-[length:var(--text-meta)] text-[var(--ink-2)]">
                        {item.description}
                      </span>
                    )}
                  </span>
                </span>
                {recentIds.includes(item.id) && (
                  <span className="shrink-0 text-[var(--ink-3)]" title={t('nav.recent')}>
                    <Clock3 aria-hidden size={13} /><span className="sr-only">{t('nav.recent')}</span>
                  </span>
                )}
              </button>
            ))
          )}
        </div>
      </div>
      {wide && <SlashCommandPreview item={activeSlashItem} />}
    </div>
  )
}
