import { memo, type ReactNode } from 'react'
import type { RichModel } from './richBlockModel'
import { renderInlineMarkdown, type InlineMarkdownHandlers } from './WeftMarkdownInline'

/**
 * `contenteditable` is set through a ref (not the JSX prop) on purpose: React warns about any
 * `contentEditable` element with children, and Preact would turn the "suppress" flag into a junk
 * attribute. A ref callback behaves identically on both runtimes.
 */
const setNonEditable = (el: HTMLElement | null) => el?.setAttribute('contenteditable', 'false')

/** Wraps a chip into one non-editable unit that remembers its Markdown source (see `richDom.ts`). */
export function richAtom(src: string, node: ReactNode, key: string): ReactNode {
  return (
    <span
      key={key}
      ref={setNonEditable}
      data-md-atom=""
      data-md-src={src}
      // Keep the caret (and the host's focus) where it is; the chip's own click still fires.
      onMouseDown={(e) => e.preventDefault()}
      className="mx-px inline-block max-w-full select-none align-baseline"
    >
      {node}
    </span>
  )
}

export interface RichContentProps {
  model: RichModel
  handlers: InlineMarkdownHandlers
  /** A task checkbox flipped: the host patches the item's prefix and re-serialises. */
  onToggleTask: (item: HTMLElement, checked: boolean) => void
}

const TASK_RE = /\[([ xX])\][ \t]+$/
/** An item set in under another stays set in while its list is edited. */
const indentOf = (prefix: string) => {
  const spaces = (/^\s*/.exec(prefix)?.[0] ?? '').replace(/\t/g, '    ').length
  return spaces > 0 ? { marginInlineStart: `${spaces / 2}em` } : undefined
}

function RichContentView({ model, handlers, onToggleTask }: RichContentProps) {
  const inline = (text: string, key: string): ReactNode =>
    text === '' ? <br /> : renderInlineMarkdown(text, key, { ...handlers, atom: richAtom })
  const first = model.lines[0]

  if (model.kind === 'heading') {
    const Tag = `h${model.level}` as 'h1' | 'h2' | 'h3' | 'h4'
    return (
      <Tag data-md-kind="heading" data-md-level={model.level} data-md-prefix={first.prefix}>
        {inline(first.text, 'rh')}
      </Tag>
    )
  }
  if (model.kind === 'quote') {
    return (
      <blockquote data-md-kind="quote" data-md-prefix={first.prefix}>
        {inline(model.lines.map((l) => l.text).join('\n'), 'rq')}
      </blockquote>
    )
  }
  if (model.kind === 'ul' || model.kind === 'ol') {
    const List = model.kind === 'ol' ? 'ol' : 'ul'
    return (
      <List data-md-kind={model.kind}>
        {model.lines.map((line, i) => {
          const task = TASK_RE.exec(line.prefix)
          const checked = task ? task[1].toLowerCase() === 'x' : false
          return (
            <li key={i} data-md-prefix={line.prefix} className={task ? 'task-list-item flex items-center gap-2' : undefined} style={indentOf(line.prefix)}>
              {task && (
                <span ref={setNonEditable} className="inline-flex shrink-0 items-center">
                  <input
                    type="checkbox"
                    data-testid={`rich-task-checkbox-${i}`}
                    aria-label={line.text}
                    defaultChecked={checked}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => onToggleTask(e.currentTarget.closest('li') as HTMLElement, e.currentTarget.checked)}
                    className="h-3.5 w-3.5 shrink-0 rounded-[3px] accent-[var(--signal)] cursor-pointer"
                  />
                </span>
              )}
              {task ? (
                <span data-md-task-text="" className={checked ? 'text-[var(--ink-3)] line-through' : undefined}>
                  {inline(line.text, `rl${i}`)}
                </span>
              ) : (
                inline(line.text, `rl${i}`)
              )}
            </li>
          )
        })}
      </List>
    )
  }
  return <p data-md-kind="paragraph">{inline(first.text, 'rp')}</p>
}

/**
 * The editable DOM of one block, rendered through the SAME inline renderer the read view uses
 * (so bold / italic / code / highlights / links / `weft://` chips look identical) but with chips
 * as atoms. It is frozen on purpose: once mounted the browser owns these nodes while the user
 * types, so it never re-renders. A new `key` mounts a fresh copy (kind change, external edit).
 */
export const RichContent = memo(RichContentView, () => true)
