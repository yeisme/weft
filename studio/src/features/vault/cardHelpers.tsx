import { Code2, FileText, Globe, Sparkles, Terminal } from 'lucide-react'
import type { AssetDTO, MediaKind } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { localizeMediaBadge, useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import { resolveAssetMediaKind } from './media/mediaKind'

export function isCodeDocument(asset: AssetDTO): boolean {
  if (resolveAssetMediaKind(asset) !== 'document') return false
  const lang = (asset.language ?? '').toLowerCase()
  return Boolean(lang) && lang !== 'markdown' && lang !== 'md' && lang !== 'text'
}

export function isWebClip(asset: AssetDTO): boolean {
  return resolveAssetMediaKind(asset) === 'document' && !isCodeDocument(asset) && asset.source_type === 'web'
}

export function isAiOrigin(asset: AssetDTO): boolean {
  return (
    asset.source_type === 'ai_chat' ||
    asset.source_type === 'cli' ||
    asset.source_type === 'mcp' ||
    asset.source_type === 'skill'
  )
}

/** Longest inline text we hold for a document asset: full note first, then excerpt and summary. */
export function getAssetBody(asset: AssetDTO): string {
  return asset.note || asset.excerpt || asset.summary || ''
}

export function getCharCount(asset: AssetDTO): number {
  const body = getAssetBody(asset)
  return body.length || (asset.blob?.size ? Math.max(1, Math.round(asset.blob.size / 3)) : 0)
}

export function extractDomain(url?: string, fallback?: string): string {
  if (url) {
    try {
      return new URL(url).hostname.replace(/^www\./, '')
    } catch {
      // fall through
    }
  }
  return fallback || 'web'
}

export type SourceBadgeIcon = 'web' | 'cli' | 'ai' | 'file' | 'code'

/** Borderless badge copy for document cards: domain, file kind or a localized source label. */
export function useSourceBadge(asset: AssetDTO, kind: MediaKind, isCode: boolean) {
  const { t } = useI18n()
  const { locale, lct } = useLibraryCraftT()
  if (isWebClip(asset)) {
    return {
      icon: 'web' as const,
      label: extractDomain(asset.source_url, asset.source_label),
      mono: true,
    }
  }
  if (isCode) return { icon: 'code' as const, label: localizeMediaBadge(locale, kind, true), mono: false }
  if (isAiOrigin(asset)) {
    return { icon: asset.source_type === 'cli' ? ('cli' as const) : ('ai' as const), label: sourceLabel(asset, t), mono: false }
  }
  if (kind === 'document') {
    return {
      icon: 'file' as const,
      label:
        asset.blob?.mime === 'text/markdown' || asset.language === 'markdown'
          ? lct('card.markdownBadge')
          : lct('card.textBadge'),
      mono: false,
    }
  }
  return { icon: 'file' as const, label: localizeMediaBadge(locale, kind), mono: false }
}

function sourceLabel(asset: AssetDTO, t: ReturnType<typeof useI18n>['t']): string {
  const key = `source.${asset.source_type}` as 'source.ai_chat'
  const localized = t(key)
  return localized !== key ? localized : asset.source_type
}

export function SourceBadgeIconGlyph({ icon }: { icon: SourceBadgeIcon }) {
  const cls = 'h-2.5 w-2.5 shrink-0'
  switch (icon) {
    case 'web':
      return <Globe className={`${cls} text-[var(--signal)]`} />
    case 'cli':
      return <Terminal className={`${cls} text-[var(--ink-2)]`} />
    case 'ai':
      return <Sparkles className={`${cls} text-[var(--star)]`} />
    case 'code':
      return <Code2 className={`${cls} text-[var(--ink-3)]`} />
    default:
      return <FileText className={`${cls} text-[var(--ink-3)]`} />
  }
}

/** One borderless badge: `--bg-well` fill, no stroke (#09). */
export function SourceBadge({
  icon,
  label,
  mono = false,
  className = '',
}: {
  icon: SourceBadgeIcon
  label: string
  mono?: boolean
  className?: string
}) {
  return (
    <span
      className={`weft-depth inline-flex min-w-0 items-center gap-1 rounded-full bg-[var(--bg-well)] px-2 py-0.5 text-[11px] text-[var(--ink-2)] ${className}`}
    >
      <SourceBadgeIconGlyph icon={icon} />
      <span className={`truncate ${mono ? 'font-mono text-[10px]' : 'font-medium'}`}>{label}</span>
    </span>
  )
}
