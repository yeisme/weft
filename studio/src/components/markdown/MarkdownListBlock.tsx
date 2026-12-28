import { useMemo, type ReactNode } from 'react'
import { listTree, type ListNode, type MdListItem } from './listSyntax'

/** A list, and the lists inside it. A list of things to do shows its boxes instead of bullets. */
export function MarkdownListBlock({ ordered, start, items, renderInline, onToggleTask }: {
  ordered: boolean
  start?: number
  items: MdListItem[]
  renderInline: (text: string, keyPrefix: string) => ReactNode
  onToggleTask?: (lineIndex: number, checked: boolean) => void
}) {
  const root = useMemo(() => listTree(ordered, start, items), [items, ordered, start])
  const draw = (node: ListNode, top: boolean): ReactNode => {
    const Tag = node.ordered ? 'ol' : 'ul'
    const tasks = !node.ordered && node.items.some(({ item }) => item.checked !== undefined)
    return (
      <Tag key={node.items[0]?.item.lineIndex} data-testid={top && tasks ? 'weft-checklist-card' : undefined} className={tasks ? 'weft-task-list' : undefined} start={node.start && node.start !== 1 ? node.start : undefined}>
        {node.items.map(({ item, inner }) => {
          const words = <span className={item.checked ? 'text-[var(--ink-3)] line-through' : undefined}>{renderInline(item.text, `li-${item.lineIndex}`)}</span>
          const nested = inner.map((child) => draw(child, false))
          if (item.checked === undefined) return <li key={item.lineIndex}>{words}{nested}</li>
          return (
            <li key={item.lineIndex} className="task-list-item">
              <input type="checkbox" data-testid={`weft-task-checkbox-${item.lineIndex}`} checked={item.checked} readOnly={!onToggleTask} aria-label={item.text}
                onClick={(e) => e.stopPropagation()} onChange={onToggleTask ? () => onToggleTask(item.lineIndex, !item.checked) : undefined} className={onToggleTask ? 'cursor-pointer' : undefined} />
              {nested.length > 0 ? <div className="min-w-0 flex-1">{words}{nested}</div> : words}
            </li>
          )
        })}
      </Tag>
    )
  }
  return draw(root, true)
}
