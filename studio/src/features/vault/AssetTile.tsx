import { Check, Code2, FileText, Globe, Play, Sparkles, Star, Terminal } from 'lucide-react'
import { formatTagLabel, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO, AssetStage } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { formatDurationMs, resolveAssetMediaKind } from './media/mediaKind'

const STAGE_DOT_COLOR: Record<AssetStage, string> = {
  spark: '#7A7973',
  curated: '#2D6AE6',
  building: '#D95D39',
  realized: '#149A6E',
  monetized: '#C58319',
}

function deterministicWaveform(seed: string, count = 28): number[] {
  let h = 2166136261
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Array.from({ length: count }, (_, idx) => {
    const wave = Math.sin(idx * 0.45 + (h & 7)) * 0.28 + 0.52
    const jitter = ((Math.imul(h + idx * 37, 2654435761) >>> 24) / 255) * 0.35
    return Math.max(0.16, Math.min(0.95, wave * 0.65 + jitter))
  })
}

function extractDomain(url?: string, fallback?: string): string {
  if (url) {
    try {
      return new URL(url).hostname.replace(/^www\./, '')
    } catch {
      // fallback
    }
  }
  return fallback || 'web'
}

interface AssetTileProps {
  asset: AssetDTO
  active: boolean
  checked: boolean
  anyChecked: boolean
  height?: number
  onSelect: () => void
  onOpen: () => void
  onToggleCheck: (e: React.MouseEvent) => void
}

export function AssetTile({
  asset,
  active,
  checked,
  anyChecked,
  height,
  onSelect,
  onOpen,
  onToggleCheck,
}: AssetTileProps) {
  const { t } = useI18n()
  const kind = resolveAssetMediaKind(asset)
  const stageColor = STAGE_DOT_COLOR[asset.stage] ?? '#8c8c86'
  const thumbUrl = asset.thumb_url || resolveAssetMediaUrl(asset.id, 'thumb256')
  const isCode =
    kind === 'document' &&
    Boolean(asset.language) &&
    asset.language !== 'markdown' &&
    asset.language !== 'md' &&
    asset.language !== 'text'
  const isWeb = asset.source_type === 'web'
  const isAiOrigin =
    asset.source_type === 'ai_chat' ||
    asset.source_type === 'cli' ||
    asset.source_type === 'mcp' ||
    asset.source_type === 'skill'

  const codePreview = asset.excerpt || asset.summary || asset.note || ''
  const previewText = isCode ? codePreview : asset.summary || asset.excerpt || asset.note || ''
  const topTags = (asset.tags ?? []).slice(0, 2).map(formatTagLabel)
  const isVisualTile = kind === 'image' || kind === 'video'

  const ringClass = active
    ? 'ring-2 ring-[var(--signal)] ring-offset-1 ring-offset-[var(--bg-canvas)] weft-card'
    : checked
      ? 'ring-2 ring-[var(--ink)]'
      : ''

  const webDomain = isWeb ? extractDomain(asset.source_url, asset.source_label) : ''

  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('application/x-weft-asset-id', asset.id)
        e.dataTransfer.setData('text/plain', `weft://asset/${asset.id}`)
        e.dataTransfer.effectAllowed = 'copyLink'
      }}
      data-asset-tile="true"
      data-testid={`asset-tile-${asset.id}`}
      data-selected={active ? 'true' : undefined}
      style={height ? { height } : undefined}
      className={`group relative flex w-full flex-col overflow-hidden rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] text-left transition-[border-color,box-shadow] duration-150 hover:border-[var(--line-strong)] ${ringClass}`}
    >
      {/* Multi-select checkbox (top-left on visual media; bottom-right on non-image tiles to avoid icon overlap) */}
      <button
        type="button"
        aria-label={`Select ${asset.title || asset.id}`}
        onClick={onToggleCheck}
        className={`absolute ${
          isVisualTile ? 'left-2 top-2' : 'bottom-2 right-2'
        } z-10 flex h-4 w-4 items-center justify-center rounded-[4px] border transition-opacity cursor-pointer ${
          checked
            ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--accent-fg)] opacity-100'
            : anyChecked
              ? 'border-[var(--line-strong)] bg-[var(--bg-surface)]/95 opacity-95'
              : 'border-[var(--line-strong)] bg-[var(--bg-surface)]/95 opacity-0 group-hover:opacity-100 focus:opacity-100'
        }`}
      >
        {checked && <Check className="h-2.5 w-2.5 stroke-[3]" />}
      </button>

      <button
        type="button"
        onClick={onSelect}
        onDoubleClick={onOpen}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            e.stopPropagation()
            onSelect()
            onOpen()
          }
        }}
        className="flex h-full w-full flex-col overflow-hidden text-left cursor-pointer focus:outline-none"
      >

      {kind === 'image' ? (
        <div className="relative h-full w-full overflow-hidden bg-[var(--bg-rail)]">
          <img
            src={thumbUrl}
            alt={asset.title || asset.id}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.015]"
          />
          {asset.rating > 0 && (
            <span
              data-testid={`tile-rating-${asset.id}`}
              className={`pointer-events-none absolute right-2 top-2 inline-flex items-center gap-0.5 rounded-[4px] bg-black/65 px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-[#f5b942] transition-opacity duration-150 ${
                active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
              }`}
            >
              <Star className="h-2.5 w-2.5 fill-current" />
              {asset.rating}
            </span>
          )}
          <div
            className={`pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/75 via-black/35 to-transparent px-2.5 pb-2 pt-6 transition-opacity duration-150 ${
              active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
            }`}
          >
            <span className="truncate text-[11px] font-medium text-white">
              {asset.title || asset.id}
            </span>
            <span
              className="h-2 w-2 shrink-0 rounded-full ring-1 ring-white/50"
              style={{ backgroundColor: stageColor }}
            />
          </div>
        </div>
      ) : kind === 'video' ? (
        <div className="relative h-full w-full overflow-hidden bg-[#141413]">
          <img
            src={thumbUrl}
            alt={asset.title || asset.id}
            loading="lazy"
            className="h-full w-full object-cover opacity-90 transition-opacity group-hover:opacity-100"
          />
          <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-[4px] bg-black/70 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-white">
            <Play className="h-2.5 w-2.5 fill-current" />
            {formatDurationMs(asset.blob?.duration_ms)}
          </span>
          <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent px-2.5 pb-2 pt-5">
            <div className="truncate text-[11px] font-medium text-white">
              {asset.title || asset.id}
            </div>
            <div className="mt-1 h-0.5 w-full overflow-hidden rounded-full bg-white/25 opacity-0 transition-opacity group-hover:opacity-100">
              <div className="h-full w-1/3 bg-white/85" />
            </div>
          </div>
        </div>
      ) : kind === 'audio' ? (
        <div className="flex h-full w-full flex-col justify-between p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]">
              <Play className="h-3 w-3 text-[var(--ink-2)]" />
              AUDIO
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
              <span className="font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
                {formatDurationMs(asset.blob?.duration_ms)}
              </span>
              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: stageColor }} />
            </span>
          </div>
          <svg
            viewBox="0 0 140 36"
            className="my-2 h-9 w-full"
            aria-hidden="true"
            data-testid={`audio-tile-wave-${asset.id}`}
          >
            {deterministicWaveform(asset.blob_sha256 || asset.id).map((amp, idx) => {
              const barH = Math.max(4, Math.round(amp * 32))
              return (
                <rect
                  key={idx}
                  x={idx * 5}
                  y={(36 - barH) / 2}
                  width="3"
                  height={barH}
                  rx="1"
                  fill={idx < 9 ? 'var(--star)' : 'var(--line-strong)'}
                />
              )
            })}
          </svg>
          <div className="flex items-center pr-6">
            <span className="truncate text-xs font-medium text-[var(--ink)]">
              {asset.title || asset.id}
            </span>
          </div>
        </div>
      ) : kind === 'interactive' ? (
        <div className="flex h-full w-full flex-col overflow-hidden">
          <div className="flex items-center justify-between border-b border-[var(--line)] bg-[var(--bg-rail)] px-2.5 py-1.5">
            <div className="flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--line-strong)]" />
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--line-strong)]" />
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--line-strong)]" />
            </div>
            <span className="flex items-center gap-1.5">
              <span className="font-mono text-[9px] font-semibold uppercase tracking-wider text-[var(--ink-3)]">
                HTML
              </span>
              <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: stageColor }} />
            </span>
          </div>
          <div className="flex flex-1 flex-col justify-between p-3">
            <div>
              <div className="line-clamp-2 break-words text-xs font-medium text-[var(--ink)]">
                {asset.title || asset.id}
              </div>
              {previewText && (
                <p className="mt-1.5 line-clamp-3 break-words font-mono text-[10px] leading-relaxed text-[var(--ink-3)]">
                  {previewText}
                </p>
              )}
            </div>
            <div className="mt-2 flex items-center pr-6 text-[10px] text-[var(--ink-3)]">
              <span className="truncate">{topTags.map((t) => `#${t}`).join(' ')}</span>
            </div>
          </div>
        </div>
      ) : isCode ? (
        <div className="flex h-full w-full flex-col overflow-hidden">
          <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--bg-rail)] px-2.5 py-1.5">
            <span className="inline-flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-[var(--ink)]">
              <Code2 className="h-3 w-3 shrink-0 text-[var(--ink-3)]" />
              <span className="truncate">{asset.title || asset.id}</span>
            </span>
            <span className="shrink-0 rounded-[3px] border border-[var(--line)] bg-[var(--bg-surface)] px-1 py-0.2 font-mono text-[9px] uppercase text-[var(--ink-2)]">
              {asset.language}
            </span>
          </div>
          <pre className="weft-fade-bottom flex-1 overflow-hidden p-2.5 font-mono text-[10px] leading-relaxed text-[var(--ink-2)] whitespace-pre-wrap break-words">
            {codePreview || '// empty snippet'}
          </pre>
        </div>
      ) : (
        <div className="flex h-full w-full flex-col justify-between p-3">
          <div className="min-h-0 flex-1 overflow-hidden">
            <div className="mb-1.5 flex items-center justify-between gap-2 text-[10px] text-[var(--ink-3)]">
              <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
                {isWeb ? (
                  <span className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] border border-[var(--line)] bg-[var(--bg-rail)] font-mono text-[8px] font-semibold uppercase text-[var(--ink-2)]">
                    {webDomain.charAt(0) || <Globe className="h-2.5 w-2.5" />}
                  </span>
                ) : isAiOrigin ? (
                  asset.source_type === 'cli' ? (
                    <Terminal className="h-3 w-3 shrink-0 text-[var(--ink-2)]" />
                  ) : (
                    <Sparkles className="h-3 w-3 shrink-0 text-[var(--star)]" />
                  )
                ) : (
                  <FileText className="h-3 w-3 shrink-0" />
                )}
                <span
                  className={
                    isWeb || asset.source_type === 'local' ? 'truncate font-mono' : 'truncate'
                  }
                >
                  {isWeb
                    ? webDomain
                    : asset.source_type === 'local'
                      ? 'MD'
                      : (() => {
                          const srcKey = `source.${asset.source_type}` as 'source.ai_chat'
                          const localized = t(srcKey)
                          return localized !== srcKey
                            ? localized
                            : asset.source_type.replace('_', ' ')
                        })()}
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
            <div className="line-clamp-2 break-words text-xs font-medium leading-snug text-[var(--ink)]">
              {asset.title || asset.id}
            </div>
            {previewText && (
              <p className="weft-fade-bottom mt-1.5 line-clamp-4 break-words text-[11px] leading-relaxed text-[var(--ink-2)]">
                {previewText}
              </p>
            )}
          </div>
          {topTags.length > 0 && (
            <div className="mt-2 flex items-center gap-1.5 overflow-hidden border-t border-[var(--line)] pr-6 pt-1.5 text-[10px] text-[var(--ink-3)]">
              {topTags.map((tag) => (
                <span key={tag} className="truncate">
                  #{tag}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
      </button>
    </div>
  )
}
