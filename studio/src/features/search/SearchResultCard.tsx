import type { ReactNode } from 'react'
import './searchCraft.css'
import {
  ArrowUpRight,
  BookOpen,
  CheckSquare,
  Hammer,
  Hash,
  Layers,
  LayoutGrid,
  LayoutTemplate,
} from 'lucide-react'
import {
  normalizeSearchEntityKind,
  type SearchEntityKind,
  type SearchHitDTO,
} from '../../api/endpoints/search'
import { Badge, type BadgeTone } from '../../components/ui/Badge'
import { useI18n } from '../../i18n'
import { useM20VaultT } from '../../i18n/m20VaultCopy'
import type { FuseRange } from './fuseSearch'
import { formatReadableSnippet, formatSearchMetaChips } from './searchMetaFormat'

interface SearchResultCardProps {
  hit: SearchHitDTO
  query: string
  onOpen: (hit: SearchHitDTO) => void
  active?: boolean
  titleIndices?: FuseRange[]
  snippetIndices?: FuseRange[]
  fuzzyMatched?: boolean
}

function escapeRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function highlightText(text: string, terms: string[]): ReactNode {
  const cleanTerms = Array.from(
    new Set(terms.map((t) => t.trim()).filter((t) => t.length >= 1)),
  ).slice(0, 6)
  if (!text || cleanTerms.length === 0) return text
  const re = new RegExp(`(${cleanTerms.map(escapeRegExp).join('|')})`, 'gi')
  const parts = text.split(re)
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark
        key={`${part}-${idx}`}
        className="rounded-[3px] bg-[var(--star-bg)] px-0.5 text-[var(--ink)]"
      >
        {part}
      </mark>
    ) : (
      part
    ),
  )
}

function renderKindIcon(kind: SearchEntityKind) {
  switch (kind) {
    case 'task':
      return <CheckSquare className="h-4 w-4 text-[var(--ok)]" />
    case 'topic':
      return <LayoutGrid className="h-4 w-4 text-[var(--star)]" />
    case 'project':
      return <Hammer className="h-4 w-4 text-[var(--signal)]" />
    case 'prototype':
      return <LayoutTemplate className="h-4 w-4 text-[var(--signal)]" />
    case 'digest':
      return <BookOpen className="h-4 w-4 text-[var(--ink-2)]" />
    case 'tag':
      return <Hash className="h-4 w-4 text-[var(--ink-3)]" />
    default:
      return <Layers className="h-4 w-4 text-[var(--ink-2)]" />
  }
}

function kindBadgeTone(kind: SearchEntityKind): BadgeTone {
  switch (kind) {
    case 'task':
      return 'ok'
    case 'project':
    case 'prototype':
      return 'signal'
    case 'topic':
      return 'star'
    default:
      return 'neutral'
  }
}

function highlightWithIndices(text: string, indices: readonly FuseRange[]): ReactNode {
  if (!text || indices.length === 0) return text
  const merged: [number, number][] = []
  const sorted = [...indices].sort((a, b) => a[0] - b[0])
  for (const [start, end] of sorted) {
    const s = Math.max(0, start)
    const e = Math.min(text.length - 1, end)
    if (s > e) continue
    const last = merged[merged.length - 1]
    if (last && s <= last[1] + 1) {
      last[1] = Math.max(last[1], e)
    } else {
      merged.push([s, e])
    }
  }
  if (merged.length === 0) return text
  const parts: ReactNode[] = []
  let cursor = 0
  for (const [start, end] of merged) {
    if (cursor < start) parts.push(text.slice(cursor, start))
    parts.push(
      <mark
        key={`fuse-${start}-${end}`}
        className="rounded-[3px] bg-[var(--star-bg)] px-0.5 text-[var(--ink)]"
      >
        {text.slice(start, end + 1)}
      </mark>,
    )
    cursor = end + 1
  }
  if (cursor < text.length) parts.push(text.slice(cursor))
  return parts
}

export function SearchResultCard({
  hit,
  query,
  onOpen,
  active = false,
  titleIndices,
  snippetIndices,
  fuzzyMatched = false,
}: SearchResultCardProps) {
  const { locale, t } = useI18n()
  const v = useM20VaultT()
  const kind = normalizeSearchEntityKind(hit.entity_kind)

  const terms =
    hit.matched_terms && hit.matched_terms.length > 0
      ? hit.matched_terms
      : query
          .split(/\s+/)
          .map((s) => s.trim())
          .filter((s) => s.length > 0 && !s.includes(':'))

  const kindLabel = (() => {
    switch (kind) {
      case 'task':
        return t('search.entityTask')
      case 'topic':
        return t('search.entityTopic')
      case 'project':
        return t('search.entityProject')
      case 'prototype':
        return locale === 'zh-CN' ? '原型' : 'Prototype'
      case 'digest':
        return t('search.entityDigest')
      case 'tag':
        return t('search.entityTag')
      default:
        return t('search.entityAsset')
    }
  })()

  const readableSnippet = formatReadableSnippet(hit.snippet)
  const metaChips = formatSearchMetaChips(kind, hit.meta, t, locale)

  return (
    <button
      type="button"
      data-testid={`search-result-card-${hit.id}`}
      data-active={active ? 'true' : undefined}
      aria-selected={active || undefined}
      onClick={() => onOpen(hit)}
      className={`l8-search-card weft-entry group flex w-full items-start gap-3 rounded-[13px] border p-3.5 text-left hover:border-[var(--line-strong)] hover:shadow-[var(--shadow-card-hover)] cursor-pointer ${
        active
          ? 'border-[var(--line-strong)] bg-[var(--signal-bg)]'
          : 'border-[var(--line)] bg-[var(--bg-surface)]'
      }`}
    >
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] border border-[var(--line)] bg-[var(--bg-canvas)]">
        {renderKindIcon(kind)}
      </span>

      <span className="min-w-0 flex-1 space-y-1">
        <span className="flex items-center justify-between gap-2">
          <span data-search-title className="truncate text-[13px] font-semibold text-[var(--ink)]">
            {titleIndices && titleIndices.length > 0
              ? highlightWithIndices(hit.title || hit.id, titleIndices)
              : highlightText(hit.title || hit.id, terms)}
          </span>
          <span className="flex shrink-0 items-center gap-1.5">
            {fuzzyMatched && (
              <Badge tone="neutral">{v('search.fuzzyBadge')}</Badge>
            )}
            <Badge tone={kindBadgeTone(kind)}>{kindLabel}</Badge>
            <ArrowUpRight className="weft-entry-arrow h-3.5 w-3.5 text-[var(--ink-3)]" />
          </span>
        </span>

        {readableSnippet && (
          <span className="line-clamp-2 block text-xs leading-relaxed text-[var(--ink-2)]">
            {snippetIndices && snippetIndices.length > 0 && readableSnippet === hit.snippet
              ? highlightWithIndices(readableSnippet, snippetIndices)
              : highlightText(readableSnippet, terms)}
          </span>
        )}

        {metaChips.length > 0 && (
          <span className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {metaChips.map((label) => (
              <span
                key={label}
                className="rounded-full border border-[var(--line)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-2)]"
              >
                {label}
              </span>
            ))}
          </span>
        )}
      </span>
    </button>
  )
}
