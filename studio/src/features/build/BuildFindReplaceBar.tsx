import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { ChevronDown, ChevronUp, Replace, Search, X } from 'lucide-react'
import { useM20EditorT } from '../../i18n/m20EditorCopy'
import { useUIStore } from '../../state/ui'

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
  const haystack = caseSensitive ? text : text.toLowerCase()
  const needle = caseSensitive ? query : query.toLowerCase()
  const out: MatchRange[] = []
  let idx = 0
  while (idx <= haystack.length - needle.length) {
    const found = haystack.indexOf(needle, idx)
    if (found === -1) break
    out.push({ start: found, end: found + needle.length })
    idx = found + Math.max(1, needle.length)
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
  const showReplace = replaceOverride ?? initialReplaceOpen

  useEffect(() => {
    if (open) {
      requestAnimationFrame(() => {
        findInputRef.current?.focus()
        findInputRef.current?.select()
      })
    }
  }, [open])

  const matches = useMemo(
    () => findDocumentMatches(doc, query, caseSensitive),
    [doc, query, caseSensitive],
  )
  const safeIdx = matches.length > 0 ? activeIdx % matches.length : 0

  const focusMatch = (index: number) => {
    const match = matches[index]
    const ta = textareaRef.current
    if (!match || !ta) return
    ta.focus()
    ta.setSelectionRange(match.start, match.end)
  }

  const step = (delta: 1 | -1) => {
    if (matches.length === 0) return
    const nextIdx = (safeIdx + delta + matches.length) % matches.length
    setActiveIdx(nextIdx)
    focusMatch(nextIdx)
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

  return (
    <div
      role="region"
      aria-label={mt('find.title')}
      data-testid="build-find-replace-bar"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onClose()
        }
      }}
      className="mx-auto mb-2 flex w-full max-w-[820px] flex-wrap items-center gap-1.5 rounded-[10px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 shadow-[var(--shadow-card)]"
    >
      <div className="relative flex min-w-[180px] flex-1 items-center">
        <Search className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-[var(--ink-3)]" />
        <input
          ref={findInputRef}
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setActiveIdx(0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              step(e.shiftKey ? -1 : 1)
            }
          }}
          data-testid="build-find-input"
          placeholder={mt('find.placeholder')}
          className="h-7 w-full rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] pr-2 pl-7 text-[12px] text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
        />
      </div>

      <button
        type="button"
        data-testid="build-find-case-btn"
        aria-pressed={caseSensitive}
        title={mt('find.caseSensitive')}
        onClick={() => {
          setCaseSensitive((v) => !v)
          setActiveIdx(0)
        }}
        className={`h-7 rounded-[6px] border px-2 font-mono text-[11px] font-semibold transition-colors cursor-pointer ${
          caseSensitive
            ? 'border-[var(--signal-border)] bg-[var(--signal-bg)] text-[var(--signal)]'
            : 'border-[var(--line)] bg-[var(--bg-well)] text-[var(--ink-2)] hover:text-[var(--ink)]'
        }`}
      >
        Aa
      </button>

      <span data-testid="build-find-count" className="min-w-[42px] text-center font-mono text-[11px] text-[var(--ink-3)] tabular-nums">
        {matches.length > 0
          ? mt('find.count', { current: safeIdx + 1, total: matches.length })
          : mt('find.noMatches')}
      </span>

      <button
        type="button"
        data-testid="build-find-prev"
        aria-label={mt('find.prev')}
        title={mt('find.prev')}
        disabled={matches.length === 0}
        onClick={() => step(-1)}
        className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] disabled:opacity-35 cursor-pointer"
      >
        <ChevronUp className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        data-testid="build-find-next"
        aria-label={mt('find.next')}
        title={mt('find.next')}
        disabled={matches.length === 0}
        onClick={() => step(1)}
        className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] disabled:opacity-35 cursor-pointer"
      >
        <ChevronDown className="h-3.5 w-3.5" />
      </button>

      {!readOnly && (
        <button
          type="button"
          data-testid="build-find-toggle-replace"
          aria-pressed={showReplace}
          title={mt('find.replaceOne')}
          onClick={() => setReplaceOverride((prev) => !(prev ?? initialReplaceOpen))}
          className={`flex h-7 w-7 items-center justify-center rounded-[6px] transition-colors cursor-pointer ${
            showReplace ? 'bg-[var(--bg-hover)] text-[var(--ink)]' : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)]'
          }`}
        >
          <Replace className="h-3.5 w-3.5" />
        </button>
      )}

      <button
        type="button"
        data-testid="build-find-close"
        aria-label={mt('find.close')}
        title={mt('find.close')}
        onClick={onClose}
        className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
      >
        <X className="h-3.5 w-3.5" />
      </button>

      {showReplace && !readOnly && (
        <div className="flex w-full items-center gap-1.5 pt-1">
          <input
            type="text"
            value={replacement}
            onChange={(e) => setReplacement(e.target.value)}
            data-testid="build-replace-input"
            placeholder={mt('replace.placeholder')}
            className="h-7 min-w-[180px] flex-1 rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5 text-[12px] text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
          />
          <button
            type="button"
            data-testid="build-replace-one"
            disabled={matches.length === 0}
            onClick={handleReplaceOne}
            className="h-7 rounded-[6px] border border-[var(--line)] bg-[var(--bg-well)] px-2.5 text-[11px] font-medium text-[var(--ink)] hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
          >
            {mt('find.replaceOne')}
          </button>
          <button
            type="button"
            data-testid="build-replace-all"
            disabled={matches.length === 0}
            onClick={handleReplaceAll}
            className="h-7 rounded-[6px] border border-[var(--signal-border)] bg-[var(--signal-bg)] px-2.5 text-[11px] font-medium text-[var(--signal)] hover:brightness-95 disabled:opacity-40 cursor-pointer"
          >
            {mt('find.replaceAll')}
          </button>
        </div>
      )}
    </div>
  )
}
