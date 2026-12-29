import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { ChevronDown, ChevronUp, Replace, Search, X } from 'lucide-react'
import { splitMarkdownIntoSourceBlocks } from '../../components/markdown/liveMarkdownBlocks'
import { Tooltip } from '../../components/ui/Tooltip'
import { useM20EditorT } from '../../i18n/m20EditorCopy'
import { useUIStore } from '../../state/ui'
import './find.css'

export interface MatchRange {
  start: number
  end: number
}

export function findDocumentMatches(
  text: string,
  query: string,
  caseSensitive: boolean,
): MatchRange[] {
  if (!query) return []
  // Case conversion can change UTF-16 length. Match literal text against the original document instead.
  const escaped = query.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&')
  const pattern = new RegExp(escaped, caseSensitive ? 'gu' : 'giu')
  const out: MatchRange[] = []
  for (const match of text.matchAll(pattern)) {
    out.push({ start: match.index, end: match.index + match[0].length })
  }
  return out
}

export function replaceAllDocumentMatches(
  text: string,
  query: string,
  replacement: string,
  caseSensitive: boolean,
): { next: string; count: number } {
  const matches = findDocumentMatches(text, query, caseSensitive)
  if (matches.length === 0) return { next: text, count: 0 }
  let out = ''
  let cursor = 0
  for (const m of matches) {
    out += text.slice(cursor, m.start) + replacement
    cursor = m.end
  }
  out += text.slice(cursor)
  return { next: out, count: matches.length }
}

interface BuildFindReplaceBarProps {
  open: boolean
  initialReplaceOpen?: boolean
  doc: string
  readOnly: boolean
  scrollRef?: RefObject<HTMLDivElement | null>
  textareaRef: RefObject<HTMLTextAreaElement | null>
  onCommitDoc: (updater: string | ((prev: string) => string), label: string, channel: string) => void
  onClose: () => void
}

export function BuildFindReplaceBar({
  open,
  initialReplaceOpen = false,
  doc,
  readOnly,
  textareaRef,
  scrollRef,
  onCommitDoc,
  onClose,
}: BuildFindReplaceBarProps) {
  const mt = useM20EditorT()
  const pushToast = useUIStore((s) => s.pushToast)
  const findInputRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [replacement, setReplacement] = useState('')
  const [caseSensitive, setCaseSensitive] = useState(false)
  const [replaceOverride, setReplaceOverride] = useState<boolean | null>(null)
  const [activeIdx, setActiveIdx] = useState(0)
  const [lastMode, setLastMode] = useState(initialReplaceOpen)
  if (lastMode !== initialReplaceOpen || (!open && replaceOverride !== null)) {
    setLastMode(initialReplaceOpen)
    setReplaceOverride(null)
  }
  const showReplace = replaceOverride ?? initialReplaceOpen

  useEffect(() => {
    if (!open) return
    const frame = requestAnimationFrame(() => {
      findInputRef.current?.focus()
      findInputRef.current?.select()
    })
    return () => cancelAnimationFrame(frame)
  }, [open, initialReplaceOpen])

  const matches = useMemo(
    () => findDocumentMatches(doc, query, caseSensitive),
    [doc, query, caseSensitive],
  )
  const safeIdx = matches.length > 0 ? activeIdx % matches.length : 0

  const active = matches[safeIdx]
  useEffect(() => {
    if (!open || !active) return
    const ta = textareaRef.current
    if (ta) {
      const offset = (pos: number) => doc.slice(0, pos).replace(/\r\n/g, '\n').length
      ta.setSelectionRange(offset(active.start), offset(active.end))
      return
    }
    const root = scrollRef?.current
    if (!root) return
    const line = doc.slice(0, active.start).split('\n').length - 1
    const block = splitMarkdownIntoSourceBlocks(doc).find((b) => b.startLine <= line && line <= b.endLine)
    if (!block) return
    // Frontmatter and an active editor can be absent from the rendered list. Use the source index.
    const target = root.querySelector<HTMLElement>('[data-block-kind][data-testid="live-md-block-' + block.index + '"]')
    if (!target) return
    target.dataset.findActive = ''
    target.scrollIntoView?.({ block: 'nearest' })
    return () => { delete target.dataset.findActive }
  }, [open, doc, active, textareaRef, scrollRef])

  const step = (delta: 1 | -1) => {
    if (matches.length === 0) return
    const nextIdx = (safeIdx + delta + matches.length) % matches.length
    setActiveIdx(nextIdx)
  }

  const handleReplaceOne = () => {
    if (readOnly || matches.length === 0) return
    const target = matches[safeIdx]
    if (!target) return
    onCommitDoc(
      (prev) => {
        const currentMatches = findDocumentMatches(prev, query, caseSensitive)
        const m = currentMatches[safeIdx] ?? currentMatches[0]
        if (!m) return prev
        return prev.slice(0, m.start) + replacement + prev.slice(m.end)
      },
      mt('find.replaceOne'),
      'find-replace-one',
    )
  }

  const handleReplaceAll = () => {
    if (readOnly || matches.length === 0) return
    let replaced = 0
    onCommitDoc(
      (prev) => {
        const res = replaceAllDocumentMatches(prev, query, replacement, caseSensitive)
        replaced = res.count
        return res.next
      },
      mt('find.replaceAll'),
      'find-replace-all',
    )
    pushToast({ tone: 'success', title: mt('find.replacedCount', { count: replaced || matches.length }) })
  }

  if (!open) return null

  const controls = [
    { key: 'prev', label: mt('find.prev'), Icon: ChevronUp, click: () => step(-1), disabled: !matches.length },
    { key: 'next', label: mt('find.next'), Icon: ChevronDown, click: () => step(1), disabled: !matches.length },
    ...(!readOnly ? [{ key: 'toggle-replace', label: mt('find.replaceOne'), Icon: Replace, click: () => setReplaceOverride(!showReplace), pressed: showReplace }] : []),
    { key: 'close', label: mt('find.close'), Icon: X, click: onClose },
  ]

  return (
    <div role="region" aria-label={mt('find.title')} data-testid="build-find-replace-bar" className="weft-find"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
          e.stopPropagation()
          onClose()
        }
      }}>
      <div className="weft-find-query">
        <Search size={15} aria-hidden="true" />
        <input ref={findInputRef} type="text" value={query} data-testid="build-find-input" aria-label={mt('find.placeholder')} placeholder={mt('find.placeholder')}
          onChange={(e) => { setQuery(e.target.value); setActiveIdx(0) }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.keyCode === 229) return
            e.preventDefault()
            step(e.shiftKey ? -1 : 1)
          }} />
        <span data-testid="build-find-count" role="status">
          {matches.length > 0 ? mt('find.count', { current: safeIdx + 1, total: matches.length }) : mt('find.noMatches')}
        </span>
      </div>
      <div className="weft-find-tools">
        <Tooltip label={mt('find.caseSensitive')}>
          <button type="button" className="weft-icon-btn" data-testid="build-find-case-btn" aria-label={mt('find.caseSensitive')} aria-pressed={caseSensitive}
            onClick={() => { setCaseSensitive((v) => !v); setActiveIdx(0) }}>Aa</button>
        </Tooltip>
        {controls.map(({ key, label, Icon, click, ...options }) => (
          <Tooltip key={key} label={label}>
            <button type="button" className="weft-icon-btn" data-testid={'build-find-' + key} aria-label={label}
              aria-pressed={'pressed' in options ? options.pressed : undefined} disabled={'disabled' in options && options.disabled} onClick={click}>
              <Icon size={16} aria-hidden="true" />
            </button>
          </Tooltip>
        ))}
      </div>
      {showReplace && !readOnly && (
        <div className="weft-find-replace">
          <input type="text" value={replacement} onChange={(e) => setReplacement(e.target.value)}
            data-testid="build-replace-input" aria-label={mt('replace.placeholder')} placeholder={mt('replace.placeholder')} />
          <button type="button" className="weft-tool" data-testid="build-replace-one" disabled={!matches.length} onClick={handleReplaceOne}>{mt('find.replaceOne')}</button>
          <button type="button" className="weft-tool" data-testid="build-replace-all" disabled={!matches.length} onClick={handleReplaceAll}>{mt('find.replaceAll')}</button>
        </div>
      )}
    </div>
  )
}
