import { useMemo } from 'react'
import type { AttachedEntity } from './agentEntities'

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

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function tokenizeComposerInline(value: string, entities: AttachedEntity[]): MirrorSegment[] {
  if (!value) return []
  const titles = Array.from(
    new Set(
      entities
        .map((e) => e.title.trim())
        .filter(Boolean)
        .sort((a, b) => b.length - a.length),
    ),
  )

  const parts: string[] = []
  if (titles.length > 0) {
    parts.push(`@(?:${titles.map(escapeRegExp).join('|')})`)
  }
  const slashPrefix = /^(\/[a-zA-Z0-9_-]+)/.exec(value)

  const out: MirrorSegment[] = []
  let rest = value
  if (slashPrefix) {
    out.push({ kind: 'slash', text: slashPrefix[1] })
    rest = value.slice(slashPrefix[1].length)
  }

  if (parts.length === 0 || !rest) {
    if (rest) out.push({ kind: 'text', text: rest })
    return out
  }

  const re = new RegExp(`(${parts.join('|')})`, 'g')
  let lastIndex = 0
  for (const match of rest.matchAll(re)) {
    const idx = match.index ?? 0
    if (idx > lastIndex) {
      out.push({ kind: 'text', text: rest.slice(lastIndex, idx) })
    }
    out.push({ kind: 'mention', text: match[0] })
    lastIndex = idx + match[0].length
  }
  if (lastIndex < rest.length) {
    out.push({ kind: 'text', text: rest.slice(lastIndex) })
  }
  return out
}

export function hasInlineHighlights(value: string, entities: AttachedEntity[]): boolean {
  if (!value) return false
  if (/^\/[a-zA-Z0-9_-]+/.test(value)) return true
  return entities.some((e) => e.title.trim() && value.includes(`@${e.title.trim()}`))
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
      className={`pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap break-words ${className}`}
    >
      <div style={{ transform: `translateY(-${scrollTop}px)` }}>
        {segments.map((seg, i) => {
          if (seg.kind === 'mention') {
            return (
              <mark
                key={i}
                data-testid="composer-inline-mention"
                className="rounded-[5px] bg-[var(--signal-bg,rgba(217,93,57,0.12))] text-[var(--signal)] shadow-[inset_0_0_0_1px_rgba(217,93,57,0.28)]"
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
                className="rounded-[5px] bg-[var(--bg-well)] font-mono text-[var(--ink)] shadow-[inset_0_0_0_1px_var(--line-strong)]"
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
