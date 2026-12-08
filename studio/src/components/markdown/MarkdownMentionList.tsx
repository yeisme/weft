import { useState } from 'react'
import {
  CheckSquare,
  ChevronRightSquare,
  Code2,
  FileText,
  Film,
  Hash,
  Heading1,
  Heading2,
  Image as ImageIcon,
  Info,
  Layers,
  Minus,
  Music,
  Sparkles,
} from 'lucide-react'
import type { MediaKind } from '../../api/types.gen'
import { useMdBuildT } from '../../i18n/mdBuildCopy'
import type { MentionCandidate, MentionFilterTab } from './mentionSources'

export interface SlashCommandItem {
  id: string
  label: string
  desc: string
  keywords: string
  icon: typeof Heading1
  run: (mbt: ReturnType<typeof useMdBuildT>['mbt']) => {
    snippet: string
    caretOffset: number
    switchToMentionAsset?: boolean
  }
}

export function buildSlashCommands(
  mbt: ReturnType<typeof useMdBuildT>['mbt'],
): SlashCommandItem[] {
  return [
    {
      id: 'h1',
      label: mbt('slash.h1'),
      desc: mbt('slash.h1Desc'),
      keywords: 'h1 heading title 一级标题 标题',
      icon: Heading1,
      run: () => ({ snippet: '# ', caretOffset: 2 }),
    },
    {
      id: 'h2',
      label: mbt('slash.h2'),
      desc: mbt('slash.h2Desc'),
      keywords: 'h2 heading subtitle 二级标题 子标题',
      icon: Heading2,
      run: () => ({ snippet: '## ', caretOffset: 3 }),
    },
    {
      id: 'checklist',
      label: mbt('slash.checklist'),
      desc: mbt('slash.checklistDesc'),
      keywords: 'todo task checklist 任务 清单 待办',
      icon: CheckSquare,
      run: () => ({ snippet: '- [ ] ', caretOffset: 6 }),
    },
    {
      id: 'code',
      label: mbt('slash.code'),
      desc: mbt('slash.codeDesc'),
      keywords: 'code block snippet 代码 代码块',
      icon: Code2,
      run: () => ({ snippet: '```ts\n\n```', caretOffset: 6 }),
    },
    {
      id: 'callout',
      label: mbt('slash.callout'),
      desc: mbt('slash.calloutDesc'),
      keywords: 'tip note callout 提示 提示块 说明',
      icon: Info,
      run: () => ({ snippet: ':::tip\n\n:::', caretOffset: 7 }),
    },
    {
      id: 'details',
      label: mbt('slash.details'),
      desc: mbt('slash.detailsDesc'),
      keywords: 'details collapse toggle 折叠 折叠块 展开',
      icon: ChevronRightSquare,
      run: (t) => {
        const prefix = `<details>\n<summary>${t('slash.sampleDetailsTitle')}</summary>\n\n`
        return {
          snippet: `${prefix}${t('slash.sampleDetailsBody')}\n</details>`,
          caretOffset: prefix.length,
        }
      },
    },
    {
      id: 'asset',
      label: mbt('slash.asset'),
      desc: mbt('slash.assetDesc'),
      keywords: 'asset image media embed 素材 资产 图片',
      icon: ImageIcon,
      run: () => ({ snippet: '@', caretOffset: 1, switchToMentionAsset: true }),
    },
    {
      id: 'hr',
      label: mbt('slash.hr'),
      desc: mbt('slash.hrDesc'),
      keywords: 'divider hr line 分割线 分隔线',
      icon: Minus,
      run: () => ({ snippet: '---\n', caretOffset: 4 }),
    },
  ]
}

function MediaIcon({ kind }: { kind?: MediaKind }) {
  if (kind === 'image') return <ImageIcon className="h-3.5 w-3.5 text-[var(--ink-3)]" />
  if (kind === 'video') return <Film className="h-3.5 w-3.5 text-[var(--ink-3)]" />
  if (kind === 'audio') return <Music className="h-3.5 w-3.5 text-[var(--ink-3)]" />
  if (kind === 'interactive') return <Sparkles className="h-3.5 w-3.5 text-[var(--ink-3)]" />
  return <FileText className="h-3.5 w-3.5 text-[var(--ink-3)]" />
}

export function MentionCandidateList({
  items,
  loading,
  activeTab,
  activeIndex,
  onHoverIndex,
  onSelect,
}: {
  items: MentionCandidate[]
  loading: boolean
  activeTab: MentionFilterTab
  activeIndex: number
  onHoverIndex: (idx: number) => void
  onSelect: (item: MentionCandidate) => void
}) {
  const { mbt } = useMdBuildT()
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, boolean>>({})

  const statusText = (status?: string) => {
    if (status === 'in_progress') return mbt('mention.taskInProgress')
    if (status === 'review') return mbt('mention.taskReview')
    if (status === 'done') return mbt('mention.taskDone')
    if (status === 'todo') return mbt('mention.taskTodo')
    return undefined
  }

  const kindLabel = (kind: MentionCandidate['kind']) => {
    if (kind === 'asset') return mbt('mention.kindAsset')
    if (kind === 'task') return mbt('mention.kindTask')
    if (kind === 'topic') return mbt('mention.kindTopic')
    if (kind === 'module') return mbt('mention.kindModule')
    return mbt('mention.kindTag')
  }

  if (loading && items.length === 0) {
    return (
      <div className="px-3 py-5 text-center text-[11px] text-[var(--ink-3)]">
        {mbt('mention.loading')}
      </div>
    )
  }

  if (items.length === 0) {
    return (
      <div className="rounded-[9px] border border-dashed border-[var(--line)] px-3 py-5 text-center text-[11px] text-[var(--ink-3)]">
        {mbt('mention.empty')}
      </div>
    )
  }

  return (
    <div className="max-h-56 space-y-0.5 overflow-y-auto pr-0.5">
      {items.map((item, idx) => {
        const selected = idx === activeIndex
        const showThumb =
          item.kind === 'asset' &&
          Boolean(item.thumbUrl) &&
          !brokenThumbs[item.id] &&
          (item.mediaKind === 'image' || item.mediaKind === 'video' || !item.mediaKind)
        const secondary =
          item.kind === 'task'
            ? statusText(item.status)
            : item.kind === 'tag' && item.count !== undefined
              ? mbt('mention.tagCount', { count: item.count })
              : item.subtitle

        return (
          <button
            key={`${item.kind}:${item.id}`}
            type="button"
            role="option"
            aria-selected={selected}
            data-testid={`mention-option-${item.kind}-${item.id}`}
            onMouseEnter={() => onHoverIndex(idx)}
            onClick={() => onSelect(item)}
            className={`flex w-full items-center gap-2.5 rounded-[9px] border px-2 py-1.5 text-left transition-colors cursor-pointer ${
              selected
                ? 'border-[var(--line-strong)] bg-[var(--bg-surface)] shadow-2xs'
                : 'border-transparent hover:bg-[var(--bg-hover)]'
            }`}
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-[7px] border border-[var(--line)] bg-[var(--bg-canvas)]">
              {showThumb ? (
                <img
                  src={item.thumbUrl}
                  alt={item.title}
                  onError={() => setBrokenThumbs((prev) => ({ ...prev, [item.id]: true }))}
                  className="h-full w-full object-cover"
                />
              ) : item.kind === 'asset' ? (
                <MediaIcon kind={item.mediaKind} />
              ) : item.kind === 'task' ? (
                <CheckSquare className="h-3.5 w-3.5 text-[var(--ok)]" />
              ) : item.kind === 'topic' ? (
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: item.color || 'var(--star)' }}
                />
              ) : item.kind === 'module' ? (
                <Layers className="h-3.5 w-3.5 text-[var(--ink-2)]" />
              ) : (
                <Hash className="h-3.5 w-3.5 text-[var(--ink-3)]" />
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-medium text-[var(--ink)]">
                {item.title}
              </span>
              {secondary && (
                <span className="block truncate text-[10px] text-[var(--ink-3)]">{secondary}</span>
              )}
            </span>
            {activeTab === 'all' && (
              <span className="shrink-0 text-[10px] text-[var(--ink-3)]">
                {kindLabel(item.kind)}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

export function SlashCommandList({
  items,
  activeIndex,
  onHoverIndex,
  onSelect,
}: {
  items: SlashCommandItem[]
  activeIndex: number
  onHoverIndex: (idx: number) => void
  onSelect: (cmd: SlashCommandItem) => void
}) {
  const { mbt } = useMdBuildT()

  if (items.length === 0) {
    return (
      <div className="rounded-[9px] border border-dashed border-[var(--line)] px-3 py-4 text-center text-[11px] text-[var(--ink-3)]">
        {mbt('mention.empty')}
      </div>
    )
  }

  return (
    <div className="max-h-60 space-y-0.5 overflow-y-auto pr-0.5">
      {items.map((cmd, idx) => {
        const Icon = cmd.icon
        const selected = idx === activeIndex
        return (
          <button
            key={cmd.id}
            type="button"
            role="option"
            aria-selected={selected}
            data-testid={`slash-option-${cmd.id}`}
            onMouseEnter={() => onHoverIndex(idx)}
            onClick={() => onSelect(cmd)}
            className={`flex w-full items-center gap-2.5 rounded-[9px] border px-2 py-1.5 text-left transition-colors cursor-pointer ${
              selected
                ? 'border-[var(--line-strong)] bg-[var(--bg-surface)] shadow-2xs'
                : 'border-transparent hover:bg-[var(--bg-hover)]'
            }`}
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] border border-[var(--line)] bg-[var(--bg-canvas)] text-[var(--ink-2)]">
              <Icon className="h-3.5 w-3.5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-medium text-[var(--ink)]">
                {cmd.label}
              </span>
              <span className="block truncate text-[10px] text-[var(--ink-3)]">{cmd.desc}</span>
            </span>
          </button>
        )
      })}
    </div>
  )
}
