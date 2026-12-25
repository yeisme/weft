import { useEffect, useRef, useState } from 'react'
import { CornerUpLeft, Pencil, Plus, Trash2, X } from 'lucide-react'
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
      className="weft-footnotes"
    >
      <div className="flex min-h-8 items-center justify-between gap-2">
        <span className="font-medium text-[var(--ink-3)]">{mt('footnotes.title')}</span>
        {editable && onAddFootnote && (
          <button
            type="button"
            data-testid="md-footnote-add"
            onClick={(e) => {
              e.stopPropagation()
              openAdd()
            }}
            className="weft-tool weft-footnote-tool !h-[28px] !px-2.5"
          >
            <Plus size={14} />{isZh ? '添加脚注' : 'Add footnote'}
          </button>
        )}
      </div>

      <ol className="!my-0 !list-none !pl-0">
        {items.map((item, idx) => {
          const isEditing = editable && editingIdx === idx
          return (
            <li
              key={`${item.id}-${idx}`}
              id={`fn-${item.id}`}
              data-testid={`md-footnote-item-${item.id}`}
              className="flex items-baseline gap-2.5 !m-0 !p-0"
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
                    className="weft-field h-8 w-16 rounded-[8px] px-2.5 text-[13px]"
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
                    className="weft-field h-8 min-w-[160px] flex-1 rounded-[8px] px-2.5 text-[13px]"
                  />
                  <button
                    type="button"
                    data-testid={`md-footnote-save-${item.id}`}
                    aria-label={isZh ? '保存脚注' : 'Save footnote'}
                    onClick={() => commitEdit(idx, item)}
                    className="at-ink inline-flex h-8 items-center rounded-full px-3.5 text-[13px] font-medium cursor-pointer"
          >
            {isZh ? '保存' : 'Save'}
                  </button>
                  <button
                    type="button"
                    data-testid={`md-footnote-cancel-${item.id}`}
                    aria-label={isZh ? '取消' : 'Cancel'}
                    onClick={() => setEditingIdx(null)}
                    className="weft-icon-btn"
            data-size="sm"
          >
            <X size={14} />
                  </button>
                </div>
              ) : (
                <>
                  <span className="shrink-0 tabular-nums text-[var(--signal)]">{item.id}</span>
                  <span
                    onClick={editable ? () => startEdit(idx, item) : undefined}
                    className={`min-w-0 flex-1 ${editable ? 'cursor-text' : ''}`}
                  >
                    {renderInline(item.text, `fn-${item.id}-${idx}`)}
                  </span>
                  <div className="weft-footnote-tool flex shrink-0 items-center self-start">
                    {editable && onUpdateFootnote && (
                      <button
                        type="button"
                        data-testid={`md-footnote-edit-${item.id}`}
                        onClick={() => startEdit(idx, item)}
                        title={isZh ? '编辑脚注' : 'Edit footnote'}
                        aria-label={isZh ? `编辑脚注 ${item.id}` : `Edit footnote ${item.id}`}
                        className="weft-icon-btn"
                        data-size="sm"
                      >
                        <Pencil size={13} />
                      </button>
                    )}
                    {editable && onDeleteFootnote && (
                      <button
                        type="button"
                        data-testid={`md-footnote-delete-${item.id}`}
                        onClick={() => onDeleteFootnote(idx)}
                        title={isZh ? '删除脚注' : 'Delete footnote'}
                        aria-label={isZh ? `删除脚注 ${item.id}` : `Delete footnote ${item.id}`}
                        className="weft-icon-btn"
                        data-size="sm"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                    <button
                      type="button"
                      data-testid={`md-footnote-back-${item.id}`}
                      onClick={() => jumpBack(item.id)}
                      title={mt('footnotes.backToRef')}
                      aria-label={mt('footnotes.backToRef')}
                      className="weft-icon-btn"
                      data-size="sm"
                    >
                      <CornerUpLeft size={13} />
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
          className="mt-1 flex flex-wrap items-center gap-1.5"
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
            className="weft-field h-8 w-16 rounded-[8px] px-2.5 text-[13px]"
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
            className="weft-field h-8 min-w-[160px] flex-1 rounded-[8px] px-2.5 text-[13px]"
          />
          <button
            type="button"
            data-testid="md-footnote-add-save"
            onClick={commitAdd}
            className="at-ink inline-flex h-8 items-center rounded-full px-3.5 text-[13px] font-medium cursor-pointer"
          >
            {isZh ? '添加' : 'Add'}
          </button>
          <button
            type="button"
            data-testid="md-footnote-add-cancel"
            onClick={() => setAdding(false)}
            aria-label={isZh ? '取消' : 'Cancel'}
            className="weft-icon-btn"
            data-size="sm"
          >
            <X size={14} />
          </button>
        </div>
      )}
    </section>
  )
}
