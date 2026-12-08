import { Code2, FileText, Globe, Play, Sparkles, Star, Terminal } from 'lucide-react'
import { formatTagLabel, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO, AssetStage } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { localizeMediaBadge, useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import type { CardScale } from '../../state/ui'
import { AudioCardPreview } from './AudioCardPreview'
import { formatDurationMs, resolveAssetMediaKind } from './media/mediaKind'

const STAGE_DOT_COLOR: Record<AssetStage, string> = {
  spark: '#7A7973',
  curated: '#2D6AE6',
  building: '#D95D39',
  realized: '#149A6E',
  monetized: '#C58319',
}

const CODE_KW_RE =
  /^(func|const|let|var|export|import|return|type|interface|class|def|async|await|if|else|for|fn|pub|struct|package)\b/

function extractDomain(url?: string, fallback?: string): string {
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

export interface AssetCardPreviewProps {
  asset: AssetDTO
  cardScale?: CardScale
}

export function AssetCardPreview({ asset, cardScale = 'md' }: AssetCardPreviewProps) {
  const { t } = useI18n()
  const { locale, lct } = useLibraryCraftT()
  const kind = resolveAssetMediaKind(asset)
  const stageColor = STAGE_DOT_COLOR[asset.stage] ?? '#7A7973'
  const thumbUrl = asset.thumb_url || resolveAssetMediaUrl(asset.id, 'thumb256')
  const isCode =
    kind === 'document' &&
    Boolean(asset.language) &&
    asset.language !== 'markdown' &&
    asset.language !== 'md' &&
    asset.language !== 'text'
  const isWeb = kind === 'document' && !isCode && asset.source_type === 'web'
  const isAiOrigin =
    asset.source_type === 'ai_chat' ||
    asset.source_type === 'cli' ||
    asset.source_type === 'mcp' ||
    asset.source_type === 'skill'

  const allTags = (asset.tags ?? []).map(formatTagLabel)
  const topTags = allTags.slice(0, 2)
  const extraTagCount = Math.max(0, allTags.length - topTags.length)
  const palette = (asset.blob?.palette ?? []).slice(0, 4)

  // 1. Image visual card — full-bleed rounded-[12px] + consistent frosted bottom caption strip
  if (kind === 'image') {
    return (
      <div className="relative h-full w-full overflow-hidden rounded-[12px] bg-[var(--bg-rail)]">
        <img
          src={thumbUrl}
          alt={asset.title || asset.id}
          loading="lazy"
          className="h-full w-full object-cover transition-transform duration-300 ease-[var(--ease-spring)] group-hover:scale-[1.025]"
        />
        <div
          data-testid={`image-caption-${asset.id}`}
          className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 border-t border-white/12 bg-black/52 px-2.5 py-1.5 backdrop-blur-md"
        >
          <div className="flex min-w-0 items-center gap-1.5">
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full ring-1 ring-white/45"
              style={{ backgroundColor: stageColor }}
            />
            <span className="truncate text-[11px] font-medium text-white">
              {asset.title || asset.id}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {palette.length > 0 && (
              <span
                aria-label={lct('card.paletteHint')}
                className="inline-flex items-center gap-0.5"
              >
                {palette.slice(0, 3).map((hex) => (
                  <span
                    key={hex}
                    className="h-2 w-2 rounded-full ring-1 ring-white/45"
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </span>
            )}
            {asset.rating > 0 && (
              <span
                data-testid={`tile-rating-${asset.id}`}
                className="inline-flex items-center gap-0.5 font-mono text-[10px] font-medium tabular-nums text-[#f5b942]"
              >
                <Star className="h-2.5 w-2.5 fill-current" />
                {asset.rating}
              </span>
            )}
          </div>
        </div>
      </div>
    )
  }

  // Video card — full-bleed with consistent frosted bottom caption + duration
  if (kind === 'video') {
    return (
      <div className="relative h-full w-full overflow-hidden rounded-[12px] bg-[#141413]">
        <img
          src={thumbUrl}
          alt={asset.title || asset.id}
          loading="lazy"
          className="h-full w-full object-cover opacity-92 transition-transform duration-300 ease-[var(--ease-spring)] group-hover:scale-[1.025] group-hover:opacity-100"
        />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 border-t border-white/12 bg-black/58 px-2.5 py-1.5 backdrop-blur-md">
          <div className="flex min-w-0 items-center gap-1.5">
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full ring-1 ring-white/45"
              style={{ backgroundColor: stageColor }}
            />
            <span className="truncate text-[11px] font-medium text-white">
              {asset.title || asset.id}
            </span>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[10px] tabular-nums text-white/90">
            <Play className="h-2.5 w-2.5 fill-current" />
            {formatDurationMs(asset.blob?.duration_ms)}
          </span>
        </div>
      </div>
    )
  }

  // 5. Audio waveform card with real inline Play/Pause
  if (kind === 'audio') {
    return (
      <AudioCardPreview
        asset={asset}
        stageColor={stageColor}
        topTags={topTags}
        cardScale={cardScale}
      />
    )
  }

  // 4b. Interactive HTML mini-window card
  if (kind === 'interactive') {
    const desc = asset.summary || asset.excerpt || asset.note || ''
    return (
      <div className="flex h-full w-full flex-col overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--line)] bg-[var(--bg-rail)]/80 px-2.5 py-1.5">
          <div className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[var(--line-strong)]" />
            <span className="h-2 w-2 rounded-full bg-[var(--line-strong)]" />
            <span className="h-2 w-2 rounded-full bg-[var(--line-strong)]" />
          </div>
          <span className="flex items-center gap-1.5">
            <span className="rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-2 py-px text-[10px] font-medium text-[var(--ink-2)]">
              {lct('card.interactiveBadge')}
            </span>
            <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: stageColor }} />
          </span>
        </div>

        <div className="flex min-h-0 flex-1 flex-col justify-between gap-2 p-3">
          {palette.length > 0 ? (
            <div className="flex h-2 w-full overflow-hidden rounded-full border border-[var(--line)]">
              {palette.map((hex) => (
                <span key={hex} className="h-full flex-1" style={{ backgroundColor: hex }} />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--bg-canvas)]/80 p-1.5">
              <span className="col-span-2 h-2 rounded-full bg-[var(--bg-active)]" />
              <span className="h-2 rounded-full bg-[var(--bg-well)]" />
            </div>
          )}

          <div className="min-h-0 flex-1 overflow-hidden">
            <div className="line-clamp-1 break-words text-xs font-semibold text-[var(--ink)]">
              {asset.title || asset.id}
            </div>
            <p className="weft-fade-bottom mt-1 line-clamp-3 break-words text-[11px] leading-relaxed text-[var(--ink-2)]">
              {desc || lct('card.emptySnippet')}
            </p>
          </div>

          <div className="flex items-center justify-between gap-1.5 pr-6 text-[10px] text-[var(--ink-3)]">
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
            {asset.rating > 0 && (
              <span
                data-testid={`tile-rating-${asset.id}`}
                className="inline-flex shrink-0 items-center gap-0.5 font-mono tabular-nums text-[var(--star)]"
              >
                <Star className="h-2.5 w-2.5 fill-current" />
                {asset.rating}
              </span>
            )}
          </div>
        </div>
      </div>
    )
  }

  // 3. Code snippet card with syntax-tinted monospace preview
  if (isCode) {
    const codeText = asset.excerpt || asset.summary || asset.note || ''
    const maxLines = cardScale === 'lg' ? 10 : cardScale === 'sm' ? 5 : 7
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
              <span className={`min-w-0 flex-1 truncate ${syntaxLineColor(line)}`}>
                {line || ' '}
              </span>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-[var(--line)] bg-[var(--bg-surface)] px-2.5 py-1.5 pr-7 text-[10px] text-[var(--ink-3)]">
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

  // 2 & 4a. Web Clip & Text / Markdown / AI Prompt editorial card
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

      <div className="line-clamp-1 break-words text-[12.5px] font-semibold leading-snug text-[var(--ink)]">
        {asset.title || asset.id}
      </div>

      <div className="min-h-0 flex-1 overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--bg-canvas)]/85 px-2.5 py-2">
        <p
          className={`weft-fade-bottom break-words text-[11px] leading-relaxed text-[var(--ink-2)] ${
            cardScale === 'lg' ? 'line-clamp-6' : cardScale === 'sm' ? 'line-clamp-2' : 'line-clamp-4'
          }`}
        >
          {rawBody || lct('card.emptySnippet')}
        </p>
      </div>

      <div className="flex items-center justify-between gap-2 pr-6 text-[10px] text-[var(--ink-3)]">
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
