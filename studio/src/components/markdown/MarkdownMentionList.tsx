import { useEffect, useRef, useState } from 'react'
import {
  CheckSquare,
  FileText,
  Film,
  Hash,
  Heading1,
  Image as ImageIcon,
  Layers,
  LayoutTemplate,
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
    /** `true` for `/bookmark`: open the asset picker limited to web clips. */
    switchToBookmark?: boolean
  }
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
  const { isZh, mbt } = useMdBuildT()
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, boolean>>({})
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const activeEl = listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')
    activeEl?.scrollIntoView?.({ block: 'nearest' })
  }, [activeIndex, items.length])

  const statusText = (status?: string) => {
    if (status === 'in_progress') return mbt('mention.taskInProgress')
    if (status === 'review') return mbt('mention.taskReview')
    if (status === 'done') return mbt('mention.taskDone')
    if (status === 'todo') return mbt('mention.taskTodo')
    return undefined
  }

  const kindLabel = (kind: MentionCandidate['kind']) => {
    if (kind === 'asset') return mbt('mention.kindAsset')
    if (kind === 'project') return isZh ? '项目' : 'Project'
    if (kind === 'prototype') return isZh ? '原型' : 'Prototype'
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
      <div className="rounded-[var(--radius-control)] bg-[var(--bg-well)] px-3 py-5 text-center text-[11px] text-[var(--ink-3)]">
        {mbt('mention.empty')}
      </div>
    )
  }

  return (
    <div ref={listRef} className="max-h-56 space-y-0.5 overflow-y-auto pr-0.5">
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
              ) : item.kind === 'project' ? (
                <FileText className="h-3.5 w-3.5 text-[var(--signal)]" />
              ) : item.kind === 'prototype' ? (
                <LayoutTemplate className="h-3.5 w-3.5 text-[var(--signal)]" />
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
      <div className="rounded-[var(--radius-control)] bg-[var(--bg-well)] px-3 py-4 text-center text-[11px] text-[var(--ink-3)]">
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
