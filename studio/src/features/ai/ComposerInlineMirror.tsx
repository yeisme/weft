import { useMemo } from 'react'
import { findInlineMentionRanges, type AttachedEntity } from './agentEntities'

interface ComposerInlineMirrorProps {
  value: string
  entities: AttachedEntity[]
  scrollTop: number
  className?: string
}

interface MirrorSegment {
  kind: 'text' | 'mention' | 'slash'
  text: string
}

export function tokenizeComposerInline(value: string, entities: AttachedEntity[]): MirrorSegment[] {
  const segments: MirrorSegment[] = []
  const slash = /^\/[a-zA-Z0-9_-]+/.exec(value)?.[0]
  if (slash) segments.push({ kind: 'slash', text: slash })
  let cursor = slash?.length ?? 0
  for (const { start, end, token } of findInlineMentionRanges(value, entities)) {
    if (start > cursor) segments.push({ kind: 'text', text: value.slice(cursor, start) })
    segments.push({ kind: 'mention', text: token })
    cursor = end
  }
  if (cursor < value.length) segments.push({ kind: 'text', text: value.slice(cursor) })
  return segments
}

export function hasInlineHighlights(value: string, entities: AttachedEntity[]): boolean {
  return /^\/[a-zA-Z0-9_-]+/.test(value) || findInlineMentionRanges(value, entities).length > 0
}

/**
 * Pixel-synchronized backdrop layer behind `<textarea>` that renders Codex-style
 * inline `@Title` mention pills and `/command` badges right inside the editable text flow
 * without breaking native Chinese/Japanese IME composition or Undo/Redo.
 */
export function ComposerInlineMirror({ value, entities, scrollTop, className = '' }: ComposerInlineMirrorProps) {
  const segments = useMemo(() => tokenizeComposerInline(value, entities), [value, entities])

  return (
    <div
      aria-hidden="true"
      data-testid="composer-inline-mirror"
      className={`weft-composer-mirror pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap break-words ${className}`}
    >
      <div style={{ transform: `translateY(-${scrollTop}px)` }}>
        {segments.map((seg, i) => {
          if (seg.kind === 'mention') {
            return (
              <mark
                key={i}
                data-testid="composer-inline-mention"
                className="rounded-[5px] bg-[var(--signal-bg)] text-[var(--signal)] shadow-[inset_0_0_0_1px_var(--signal-border)]"
              >
                {seg.text}
              </mark>
            )
          }
          if (seg.kind === 'slash') {
            return (
              <mark
                key={i}
                data-testid="composer-inline-slash"
                className="rounded-[5px] bg-[var(--bg-well)] text-[var(--ink)] shadow-[inset_0_0_0_1px_var(--line-strong)]"
              >
                {seg.text}
              </mark>
            )
          }
          return (
            <span key={i} className="text-[var(--ink)]">
              {seg.text}
            </span>
          )
        })}
        {value.endsWith('\n') ? '\u200b' : null}
      </div>
    </div>
  )
}
