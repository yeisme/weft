import { useEffect, useRef, useState } from 'react'
import { Check, CornerUpLeft, Pencil, Plus, Trash2, X } from 'lucide-react'
import { useI18n } from '../../i18n'
import { useM20EditorT } from '../../i18n/m20EditorCopy'

export interface FootnoteItem {
  id: string
  text: string
}

interface MarkdownFootnotesBlockProps {
  items: FootnoteItem[]
  renderInline: (text: string, keyPrefix: string) => React.ReactNode
  editable?: boolean
  onUpdateFootnote?: (index: number, next: FootnoteItem) => void
  onAddFootnote?: (next: FootnoteItem) => void
  onDeleteFootnote?: (index: number) => void
}

function nextFootnoteId(items: FootnoteItem[]): string {
  const used = new Set(items.map((item) => item.id))
  let num = items.length + 1
  while (used.has(String(num))) num += 1
  return String(num)
}

function escapeCssId(id: string): string {
  return typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
    ? `#${CSS.escape(id)}`
    : `[id="${id.replace(/"/g, '\\"')}"]`
}

export function MarkdownFootnotesBlock({
  items,
  renderInline,
  editable = false,
  onUpdateFootnote,
  onAddFootnote,
  onDeleteFootnote,
}: MarkdownFootnotesBlockProps) {
  const { locale } = useI18n()
  const isZh = locale === 'zh-CN'
  const mt = useM20EditorT()
  const sectionRef = useRef<HTMLElement>(null)
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [editingIdx, setEditingIdx] = useState<number | null>(null)
  const [draftId, setDraftId] = useState('')
  const [draftText, setDraftText] = useState('')
  const [adding, setAdding] = useState(false)
  const [newId, setNewId] = useState('')
  const [newText, setNewText] = useState('')

  useEffect(
    () => () => {
      if (flashTimerRef.current !== null) clearTimeout(flashTimerRef.current)
    },
    [],
  )

  const jumpBack = (id: string) => {
    if (typeof document === 'undefined') return
    const scope = sectionRef.current?.closest(
      '.weft-doc, [data-testid="shared-document-page"], [data-testid="weft-md-rendered"]',
    )
    const targetId = `fnref-${id}`
    const target =
      scope?.querySelector<HTMLElement>(escapeCssId(targetId)) ?? document.getElementById(targetId)
    if (!target) return
    if (typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
    target.classList.remove('weft-heading-flash')
    void target.offsetWidth
    target.classList.add('weft-heading-flash')
    if (flashTimerRef.current !== null) clearTimeout(flashTimerRef.current)
    flashTimerRef.current = setTimeout(() => {
      target.classList.remove('weft-heading-flash')
      flashTimerRef.current = null
    }, 1200)
  }

  const startEdit = (idx: number, item: FootnoteItem) => {
    setAdding(false)
    setEditingIdx(idx)
    setDraftId(item.id)
    setDraftText(item.text)
  }

  const commitEdit = (idx: number, fallback: FootnoteItem) => {
    const cleanId = draftId.trim().replace(/[^a-zA-Z0-9_-]/g, '') || fallback.id
    const cleanText = draftText.trim() || fallback.text
    onUpdateFootnote?.(idx, { id: cleanId, text: cleanText })
    setEditingIdx(null)
  }

  const openAdd = () => {
    setEditingIdx(null)
    setNewId(nextFootnoteId(items))
    setNewText('')
    setAdding(true)
  }

  const commitAdd = () => {
    const cleanId = newId.trim().replace(/[^a-zA-Z0-9_-]/g, '') || nextFootnoteId(items)
    const cleanText = newText.trim() || (isZh ? '补充说明' : 'Footnote note')
    onAddFootnote?.({ id: cleanId, text: cleanText })
    setAdding(false)
    setNewText('')
  }

  return (
    <section
      ref={sectionRef}
      aria-label={mt('footnotes.title')}
      data-testid="md-footnotes-block"
      data-md-interactive={editable ? 'true' : undefined}
      onClick={editable ? (e) => e.stopPropagation() : undefined}
      className="mt-5 border-t border-[var(--line)] pt-3 text-[12px] text-[var(--ink-2)]"
    >
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-3)]">
          {mt('footnotes.title')}
        </span>
        {editable && onAddFootnote && (
          <button
            type="button"
            data-testid="md-footnote-add"
            onClick={(e) => {
              e.stopPropagation()
              openAdd()
            }}
            className="inline-flex items-center gap-1 rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--ink-2)] transition-colors hover:border-[var(--line-strong)] hover:text-[var(--ink)] cursor-pointer"
          >
            <Plus className="h-3 w-3" />
            <span>{isZh ? '添加脚注' : 'Add footnote'}</span>
          </button>
        )}
      </div>

      <ol className="space-y-1.5 pl-4">
        {items.map((item, idx) => {
          const isEditing = editable && editingIdx === idx
          return (
            <li
              key={`${item.id}-${idx}`}
              id={`fn-${item.id}`}
              data-testid={`md-footnote-item-${item.id}`}
              className="group/fn flex items-baseline gap-2 rounded-[6px] px-1.5 py-0.5 leading-relaxed transition-colors hover:bg-[var(--bg-hover)]/60"
            >
              {isEditing ? (
                <div className="flex flex-1 flex-wrap items-center gap-1.5 py-0.5">
                  <input
                    type="text"
                    value={draftId}
                    data-testid={`md-footnote-edit-id-${item.id}`}
                    aria-label={isZh ? '脚注编号' : 'Footnote ID'}
                    onChange={(e) => setDraftId(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        commitEdit(idx, item)
                      } else if (e.key === 'Escape') {
                        e.preventDefault()
                        setEditingIdx(null)
                      }
                    }}
                    className="h-6 w-16 rounded-[5px] border border-[var(--line-strong)] bg-[var(--bg-canvas)] px-1.5 font-mono text-[11px] text-[var(--signal)] focus:border-[var(--signal)]"
                  />
                  <input
                    type="text"
                    value={draftText}
                    data-testid={`md-footnote-edit-text-${item.id}`}
                    aria-label={isZh ? '脚注内容' : 'Footnote text'}
                    autoFocus
                    onChange={(e) => setDraftText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        commitEdit(idx, item)
                      } else if (e.key === 'Escape') {
                        e.preventDefault()
                        setEditingIdx(null)
                      }
                    }}
                    className="h-6 min-w-[160px] flex-1 rounded-[5px] border border-[var(--line-strong)] bg-[var(--bg-canvas)] px-2 text-[12px] text-[var(--ink)] focus:border-[var(--signal)]"
                  />
                  <button
                    type="button"
                    data-testid={`md-footnote-save-${item.id}`}
                    aria-label={isZh ? '保存脚注' : 'Save footnote'}
                    onClick={() => commitEdit(idx, item)}
                    className="inline-flex h-6 items-center gap-1 rounded-[5px] bg-[var(--accent)] px-2 text-[10.5px] font-medium text-[var(--accent-fg)] hover:opacity-90 cursor-pointer"
                  >
                    <Check className="h-3 w-3" />
                    <span>{isZh ? '保存' : 'Save'}</span>
                  </button>
                  <button
                    type="button"
                    data-testid={`md-footnote-cancel-${item.id}`}
                    aria-label={isZh ? '取消' : 'Cancel'}
                    onClick={() => setEditingIdx(null)}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-[5px] text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ) : (
                <>
                  <span className="shrink-0 font-mono text-[10px] font-semibold text-[var(--signal)]">
                    [{item.id}]
                  </span>
                  <span
                    onClick={editable ? () => startEdit(idx, item) : undefined}
                    className={`min-w-0 flex-1 ${editable ? 'cursor-text' : ''}`}
                  >
                    {renderInline(item.text, `fn-${item.id}-${idx}`)}
                  </span>
                  <div className="flex shrink-0 items-center gap-0.5">
                    {editable && onUpdateFootnote && (
                      <button
                        type="button"
                        data-testid={`md-footnote-edit-${item.id}`}
                        onClick={() => startEdit(idx, item)}
                        title={isZh ? '编辑脚注' : 'Edit footnote'}
                        aria-label={isZh ? `编辑脚注 ${item.id}` : `Edit footnote ${item.id}`}
                        className="inline-flex items-center gap-0.5 rounded-[4px] px-1.5 py-0.5 text-[10px] text-[var(--ink-3)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
                      >
                        <Pencil className="h-2.5 w-2.5" />
                        <span>{isZh ? '编辑' : 'Edit'}</span>
                      </button>
                    )}
                    {editable && onDeleteFootnote && (
                      <button
                        type="button"
                        data-testid={`md-footnote-delete-${item.id}`}
                        onClick={() => onDeleteFootnote(idx)}
                        title={isZh ? '删除脚注' : 'Delete footnote'}
                        aria-label={isZh ? `删除脚注 ${item.id}` : `Delete footnote ${item.id}`}
                        className="inline-flex items-center rounded-[4px] p-1 text-[var(--ink-3)] transition-colors hover:bg-[var(--danger-bg)] hover:text-[var(--danger)] cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      data-testid={`md-footnote-back-${item.id}`}
                      onClick={() => jumpBack(item.id)}
                      title={mt('footnotes.backToRef')}
                      aria-label={mt('footnotes.backToRef')}
                      className="inline-flex shrink-0 items-center rounded-[4px] p-1 text-[var(--ink-3)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
                    >
                      <CornerUpLeft className="h-3 w-3" />
                    </button>
                  </div>
                </>
              )}
            </li>
          )
        })}
      </ol>

      {editable && adding && (
        <div
          data-testid="md-footnote-add-form"
          className="mt-2 flex flex-wrap items-center gap-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] p-2"
        >
          <input
            type="text"
            value={newId}
            data-testid="md-footnote-add-id"
            aria-label={isZh ? '新脚注编号' : 'New footnote ID'}
            placeholder="id"
            onChange={(e) => setNewId(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                commitAdd()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                setAdding(false)
              }
            }}
            className="h-6 w-16 rounded-[5px] border border-[var(--line)] bg-[var(--bg-canvas)] px-1.5 font-mono text-[11px] text-[var(--signal)] focus:border-[var(--signal)]"
          />
          <input
            type="text"
            value={newText}
            data-testid="md-footnote-add-text"
            aria-label={isZh ? '新脚注内容' : 'New footnote text'}
            placeholder={isZh ? '输入脚注说明…' : 'Enter footnote explanation…'}
            autoFocus
            onChange={(e) => setNewText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                commitAdd()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                setAdding(false)
              }
            }}
            className="h-6 min-w-[160px] flex-1 rounded-[5px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2 text-[12px] text-[var(--ink)] focus:border-[var(--signal)]"
          />
          <button
            type="button"
            data-testid="md-footnote-add-save"
            onClick={commitAdd}
            className="inline-flex h-6 items-center gap-1 rounded-[5px] bg-[var(--accent)] px-2 text-[10.5px] font-medium text-[var(--accent-fg)] hover:opacity-90 cursor-pointer"
          >
            <Check className="h-3 w-3" />
            <span>{isZh ? '添加' : 'Add'}</span>
          </button>
          <button
            type="button"
            data-testid="md-footnote-add-cancel"
            onClick={() => setAdding(false)}
            aria-label={isZh ? '取消' : 'Cancel'}
            className="inline-flex h-6 w-6 items-center justify-center rounded-[5px] text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}
    </section>
  )
}
