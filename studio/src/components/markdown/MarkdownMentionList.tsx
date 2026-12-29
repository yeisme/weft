import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  CheckSquare,
  FileText,
  Film,
  Hash,
  Image as ImageIcon,
  Layers,
  LayoutTemplate,
  Music,
  Globe,
  type LucideIcon,
} from 'lucide-react'
import { useMdBuildT } from '../../i18n/mdBuildCopy'
import './caretMenu.css'
import type { MentionCandidate, MentionFilterTab } from './mentionSources'

export interface SlashCommandItem {
  id: string
  label: string
  desc: string
  keywords: string
  icon: LucideIcon
  run: (mbt: ReturnType<typeof useMdBuildT>['mbt']) => {
    snippet: string
    caretOffset: number
    switchToMentionAsset?: boolean
    /** `true` for `/bookmark`: open the asset picker limited to web clips. */
    switchToBookmark?: boolean
  }
}

/** The list keeps the chosen line in sight while the arrow keys walk through it. */
function CaretList({ activeIndex, count, children }: { activeIndex: number; count: number; children: ReactNode }) {
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [activeIndex, count])
  return <div ref={list} className="weft-caret-list">{children}</div>
}

const MEDIA_SIGNS: Record<string, LucideIcon> = { image: ImageIcon, video: Film, audio: Music, interactive: Globe }
const KIND_SIGNS: Partial<Record<MentionCandidate['kind'], LucideIcon>> = { project: FileText, prototype: LayoutTemplate, task: CheckSquare, module: Layers, tag: Hash }

function CandidateSign({ item }: { item: MentionCandidate }) {
  const [broken, setBroken] = useState(false)
  if (item.kind === 'topic') return <i style={{ backgroundColor: item.color || 'var(--ink-3)' }} />
  if (item.kind === 'asset' && item.thumbUrl && !broken) return <img src={item.thumbUrl} alt="" onError={() => setBroken(true)} />
  const Sign = (item.kind === 'asset' ? MEDIA_SIGNS[item.mediaKind ?? ''] : KIND_SIGNS[item.kind]) ?? FileText
  return <Sign size={15} strokeWidth={1.8} aria-hidden="true" />
}

export function MentionCandidateList({ items, loading, activeTab, activeIndex, onHoverIndex, onSelect }: {
  items: MentionCandidate[]
  loading: boolean
  activeTab: MentionFilterTab
  activeIndex: number
  onHoverIndex: (idx: number) => void
  onSelect: (item: MentionCandidate) => void
}) {
  const { isZh, mbt } = useMdBuildT()

  const kinds: Record<MentionCandidate['kind'], string> = {
    asset: mbt('mention.kindAsset'), project: isZh ? '文档' : 'Document', prototype: isZh ? '原型' : 'Prototype',
    task: mbt('mention.kindTask'), topic: mbt('mention.kindTopic'), module: mbt('mention.kindModule'), tag: mbt('mention.kindTag'),
  }
  const states: Record<string, string> = {
    todo: mbt('mention.taskTodo'), in_progress: mbt('mention.taskInProgress'), review: mbt('mention.taskReview'), done: mbt('mention.taskDone'),
  }
  const hintOf = (item: MentionCandidate) =>
    item.kind === 'task' ? states[item.status ?? ''] : item.kind === 'tag' && item.count !== undefined ? mbt('mention.tagCount', { count: item.count }) : item.subtitle

  if (items.length === 0) return <div className="weft-caret-none">{mbt(loading ? 'mention.loading' : 'mention.empty')}</div>

  return (
    <CaretList activeIndex={activeIndex} count={items.length}>
      {items.map((item, idx) => (
        <button
          key={`${item.kind}:${item.id}`} type="button" role="option" aria-selected={idx === activeIndex} data-testid={`mention-option-${item.kind}-${item.id}`}
          onMouseEnter={() => onHoverIndex(idx)} onClick={() => onSelect(item)} className="weft-menu-row"
        >
          <span className="weft-caret-sign"><CandidateSign item={item} /></span>
          <span className="weft-caret-name">{item.title}</span>
          <span className="weft-caret-hint">{hintOf(item)}</span>
          {activeTab === 'all' && <span className="weft-caret-end">{kinds[item.kind]}</span>}
        </button>
      ))}
    </CaretList>
  )
}

export function SlashCommandList({ items, activeIndex, onHoverIndex, onSelect }: {
  items: SlashCommandItem[]
  activeIndex: number
  onHoverIndex: (idx: number) => void
  onSelect: (cmd: SlashCommandItem) => void
}) {
  const { mbt } = useMdBuildT()
  return (
    <>
      <div className="weft-caret-title">{mbt('slash.title')}</div>
      {items.length === 0 ? <div data-testid="markdown-slash-empty" className="weft-caret-none">{mbt('slash.empty')}</div> : (
        <CaretList activeIndex={activeIndex} count={items.length}>
          {items.map((cmd, idx) => (
            <button
              key={cmd.id} type="button" role="option" aria-selected={idx === activeIndex} data-testid={`slash-option-${cmd.id}`}
              onMouseEnter={() => onHoverIndex(idx)} onClick={() => onSelect(cmd)} className="weft-menu-row"
            >
              <cmd.icon size={16} strokeWidth={1.8} aria-hidden="true" />
              <span className="weft-caret-name">{cmd.label}</span>
              <span className="weft-caret-hint" data-end="">{cmd.desc}</span>
            </button>
          ))}
        </CaretList>
      )}
    </>
  )
}
