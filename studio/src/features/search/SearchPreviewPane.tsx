import type { ReactNode } from 'react'
import { BookOpen, CheckSquare, FileCode2, Globe, Hammer, Hash, Layers, LayoutGrid, LayoutTemplate, Music, Play } from 'lucide-react'
import {
  normalizeSearchEntityKind,
  type SearchEntityKind,
  type SearchHitDTO,
} from '../../api/endpoints/search'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { Badge, type BadgeTone } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { useI18n, type TranslatorFn } from '../../i18n'
import { useM18SpacesT } from '../../i18n/m18SpacesCopy'
import { formatReadableSnippet, formatSearchMetaChips } from './searchMetaFormat'

interface SearchPreviewPaneProps {
  hit: SearchHitDTO | null
  query: string
  onOpen: (hit: SearchHitDTO) => void
  t: TranslatorFn
}

function kindTone(kind: SearchEntityKind): BadgeTone {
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

function assetFallbackIcon(mediaKind: string) {
  if (mediaKind === 'audio') return <Music className="h-7 w-7" />
  if (mediaKind === 'url' || mediaKind === 'bookmark') return <Globe className="h-7 w-7" />
  return <FileCode2 className="h-7 w-7" />
}

function kindIcon(kind: SearchEntityKind) {
  switch (kind) {
    case 'task':
      return <CheckSquare className="h-5 w-5 text-[var(--ok)]" />
    case 'topic':
      return <LayoutGrid className="h-5 w-5 text-[var(--star)]" />
    case 'project':
      return <Hammer className="h-5 w-5 text-[var(--signal)]" />
    case 'prototype':
      return <LayoutTemplate className="h-5 w-5 text-[var(--signal)]" />
    case 'digest':
      return <BookOpen className="h-5 w-5 text-[var(--ink-2)]" />
    case 'tag':
      return <Hash className="h-5 w-5 text-[var(--ink-3)]" />
    default:
      return <Layers className="h-5 w-5 text-[var(--ink-2)]" />
  }
}

export function SearchPreviewPane({ hit, query, onOpen, t }: SearchPreviewPaneProps) {
  const { locale } = useI18n()
  const spt = useM18SpacesT()

  const asideClass =
    'hidden @min-[800px]:flex @min-[800px]:self-start sticky top-0 @min-[800px]:top-2 w-[380px] shrink-0 flex-col gap-3 rounded-[16px] border border-[var(--line)] bg-[var(--bg-surface)] p-4'

  if (!hit) {
    return (
      <aside
        data-testid="search-preview-pane"
        aria-label={spt('searchPreviewPaneAria')}
        className={asideClass}
      >
        <EmptyState variant="region" title={spt('searchPreviewEmpty')} />
      </aside>
    )
  }

  const kind = normalizeSearchEntityKind(hit.entity_kind)
  const mediaKind = typeof hit.meta?.media_kind === 'string' ? hit.meta.media_kind : ''
  const hasVisual = kind === 'asset' && (mediaKind === 'image' || mediaKind === 'video')
  const readableSnippet = formatReadableSnippet(hit.snippet)
  const chips = formatSearchMetaChips(kind, hit.meta, t, locale)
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

  return (
    <aside
      data-testid="search-preview-pane"
      aria-label={spt('searchPreviewPaneAria')}
      className={asideClass}
    >
      <div className="aspect-[4/3] w-full overflow-hidden rounded-[12px] bg-[var(--bg-canvas)]">
        {hasVisual ? (
          <div className="relative h-full w-full">
            <img
              src={resolveAssetMediaUrl(hit.id, 'preview1024')}
              alt={hit.title || hit.id}
              className="h-full w-full object-cover"
            />
            {mediaKind === 'video' && (
              <span className="absolute inset-0 flex items-center justify-center bg-black/20">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--bg-surface)]/90 text-[var(--ink)]">
                  <Play className="h-4 w-4" />
                </span>
              </span>
            )}
          </div>
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-[var(--ink-3)]">
            {kind === 'asset' ? assetFallbackIcon(mediaKind) : kindIcon(kind)}
            <span className="text-[11px] font-medium uppercase tracking-wider">
              {kindLabel}
            </span>
          </div>
        )}
      </div>

      <div className="flex items-center gap-2">
        <Badge tone={kindTone(kind)}>{kindLabel}</Badge>
        <span className="font-mono text-[10px] text-[var(--ink-3)]">
          {spt('searchSelectedHint')}
        </span>
      </div>

      <h2 className="text-[14px] font-semibold leading-snug text-[var(--ink)]">
        {highlightText(hit.title || hit.id, terms)}
      </h2>

      {readableSnippet && (
        <p className="line-clamp-4 text-xs leading-relaxed text-[var(--ink-2)]">
          {highlightText(readableSnippet, terms)}
        </p>
      )}

      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {chips.map((label) => (
            <span
              key={label}
              className="rounded-full border border-[var(--line)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-2)]"
            >
              {label}
            </span>
          ))}
        </div>
      )}

      {query.trim() && (
        <div className="truncate font-mono text-[10px] text-[var(--ink-3)]">“{query.trim()}”</div>
      )}

      <Button
        size="sm"
        variant="primary"
        className="mt-auto w-full"
        onClick={() => onOpen(hit)}
      >
        {spt('searchOpenHint')}
      </Button>
    </aside>
  )
}
