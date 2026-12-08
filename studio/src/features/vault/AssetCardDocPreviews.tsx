import { Code2, FileText, Globe, Sparkles, Star, Terminal } from 'lucide-react'
import type { AssetDTO } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { localizeMediaBadge, useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import type { MediaKind } from '../../api/types.gen'

const CODE_KW_RE =
  /^(func|const|let|var|export|import|return|type|interface|class|def|async|await|if|else|for|fn|pub|struct|package)\b/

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

function syntaxLineColor(line: string): string {
  const trimmed = line.trimStart()
  if (trimmed.startsWith('//') || trimmed.startsWith('#') || trimmed.startsWith('/*')) {
    return 'text-[var(--syn-comment)]'
  }
  if (CODE_KW_RE.test(trimmed)) return 'text-[var(--syn-keyword)]'
  if (/['"`]/.test(trimmed)) return 'text-[var(--syn-string)]'
  return 'text-[var(--ink-2)]'
}

export function CompactDocCardPreview({
  asset,
  kind,
  isCode,
  isWeb,
  stageColor,
}: {
  asset: AssetDTO
  kind: MediaKind
  isCode: boolean
  isWeb: boolean
  stageColor: string
}) {
  const { locale } = useLibraryCraftT()
  const compactLabel = isWeb
    ? extractDomain(asset.source_url, asset.source_label)
    : localizeMediaBadge(locale, kind, isCode)

  return (
    <div className="relative flex h-full w-full flex-col justify-between p-2.5">
      <div className="flex items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-well)] px-1.5 py-0.5 text-[9.5px] font-medium text-[var(--ink-2)]">
          {isCode ? (
            <Code2 className="h-2.5 w-2.5 text-[var(--ink-3)]" />
          ) : isWeb ? (
            <Globe className="h-2.5 w-2.5 text-[var(--signal)]" />
          ) : (
            <FileText className="h-2.5 w-2.5 text-[var(--ink-3)]" />
          )}
          <span className="max-w-[78px] truncate">{compactLabel}</span>
        </span>
        <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: stageColor }} />
      </div>
      <div className="line-clamp-2 break-words text-[11.5px] font-semibold leading-snug text-[var(--ink)]">
        {asset.title || asset.id}
      </div>
    </div>
  )
}

export function CodeCardPreview({
  asset,
  stageColor,
  isHero,
}: {
  asset: AssetDTO
  stageColor: string
  isHero: boolean
}) {
  const { locale, lct } = useLibraryCraftT()
  const codeText = asset.excerpt || asset.summary || asset.note || ''
  const maxLines = isHero ? 11 : 7
  const lines = (codeText || lct('card.emptySnippet')).split('\n').slice(0, maxLines)

  return (
    <div className="flex h-full w-full flex-col overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--bg-rail)]/80 px-2.5 py-1.5">
        <span className="inline-flex min-w-0 items-center gap-1.5 text-[11.5px] font-medium text-[var(--ink)]">
          <Code2 className="h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]" />
          <span className="truncate">{asset.title || asset.id}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          <span className="rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-1.5 py-px font-mono text-[9.5px] uppercase text-[var(--ink-2)]">
            {asset.language}
          </span>
          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: stageColor }} />
        </span>
      </div>

      <div className="weft-fade-bottom min-h-0 flex-1 overflow-hidden bg-[var(--bg-canvas)]/75 px-2.5 py-2 font-mono text-[10.5px]">
        {lines.map((line, idx) => (
          <div key={idx} className="flex gap-2 leading-[1.5]">
            <span className="w-4 shrink-0 select-none text-right text-[9.5px] tabular-nums text-[var(--ink-3)]/70">
              {idx + 1}
            </span>
            <span className={`min-w-0 flex-1 truncate ${syntaxLineColor(line)}`}>{line || ' '}</span>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-[var(--line)] bg-[var(--bg-surface)] px-2.5 py-2 pr-9 text-[10px] text-[var(--ink-3)]">
        <span>{localizeMediaBadge(locale, 'document', true)}</span>
        {asset.rating > 0 && (
          <span
            data-testid={`tile-rating-${asset.id}`}
            className="inline-flex items-center gap-0.5 font-mono tabular-nums text-[var(--star)]"
          >
            <Star className="h-2.5 w-2.5 fill-current" />
            {asset.rating}
          </span>
        )}
      </div>
    </div>
  )
}

export function EditorialDocCardPreview({
  asset,
  isWeb,
  isAiOrigin,
  isHero,
  stageColor,
  topTags,
  extraTagCount,
}: {
  asset: AssetDTO
  isWeb: boolean
  isAiOrigin: boolean
  isHero: boolean
  stageColor: string
  topTags: string[]
  extraTagCount: number
}) {
  const { t } = useI18n()
  const { lct } = useLibraryCraftT()
  const webDomain = isWeb ? extractDomain(asset.source_url, asset.source_label) : ''
  const rawBody = asset.excerpt || asset.summary || asset.note || ''
  const charCount =
    rawBody.length || (asset.blob?.size ? Math.max(1, Math.round(asset.blob.size / 3)) : 0)
  const sourcePill = isWeb
    ? webDomain
    : asset.source_type === 'local'
      ? asset.blob?.mime === 'text/markdown' || asset.language === 'markdown'
        ? lct('card.markdownBadge')
        : lct('card.textBadge')
      : (() => {
          const srcKey = `source.${asset.source_type}` as 'source.ai_chat'
          const localized = t(srcKey)
          return localized !== srcKey ? localized : lct('card.textBadge')
        })()

  return (
    <div className="flex h-full w-full flex-col justify-between gap-2 p-3">
      <div className="flex items-center justify-between gap-2 text-[10px]">
        <span className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--bg-well)] px-2 py-0.5 text-[var(--ink-2)]">
          {isWeb ? (
            <Globe className="h-2.5 w-2.5 shrink-0 text-[var(--signal)]" />
          ) : isAiOrigin ? (
            asset.source_type === 'cli' ? (
              <Terminal className="h-2.5 w-2.5 shrink-0 text-[var(--ink-2)]" />
            ) : (
              <Sparkles className="h-2.5 w-2.5 shrink-0 text-[var(--star)]" />
            )
          ) : (
            <FileText className="h-2.5 w-2.5 shrink-0 text-[var(--ink-3)]" />
          )}
          <span className={`truncate font-medium ${isWeb ? 'font-mono text-[10px]' : ''}`}>
            {sourcePill}
          </span>
        </span>

        <span className="flex shrink-0 items-center gap-1.5">
          {asset.rating > 0 && (
            <span
              data-testid={`tile-rating-${asset.id}`}
              className="inline-flex items-center gap-0.5 font-mono text-[10px] tabular-nums text-[var(--star)]"
            >
              <Star className="h-2.5 w-2.5 fill-current" />
              {asset.rating}
            </span>
          )}
          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: stageColor }} />
        </span>
      </div>

      <div
        className={`line-clamp-1 break-words font-semibold leading-snug text-[var(--ink)] ${
          isHero ? 'text-[13.5px]' : 'text-[12.5px]'
        }`}
      >
        {asset.title || asset.id}
      </div>

      <div className="min-h-0 flex-1 overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--bg-canvas)]/85 px-2.5 py-2">
        <p
          className={`weft-fade-bottom break-words text-[11px] leading-relaxed text-[var(--ink-2)] ${
            isHero ? 'line-clamp-6' : 'line-clamp-4'
          }`}
        >
          {rawBody || lct('card.emptySnippet')}
        </p>
      </div>

      <div className="flex items-center justify-between gap-2 pr-8 text-[10px] text-[var(--ink-3)]">
        <span className="shrink-0 font-mono tabular-nums">
          {charCount > 0 ? lct('card.charCount', { count: charCount }) : isWeb ? lct('card.webLink') : ''}
        </span>
        <div className="flex min-w-0 items-center gap-1 overflow-hidden">
          {topTags.map((tag) => (
            <span
              key={tag}
              className="truncate rounded-full bg-[var(--bg-well)] px-1.5 py-0.5 text-[10px] text-[var(--ink-2)]"
            >
              #{tag}
            </span>
          ))}
          {extraTagCount > 0 && <span className="shrink-0">+{extraTagCount}</span>}
        </div>
      </div>
    </div>
  )
}
