import { Command, FileText, Hammer, Music } from 'lucide-react'
import { resolveAssetMediaUrl } from '../api/endpoints/vault'
import { useShellT } from '../i18n/m18ShellCopy'
import type { CommandItem } from './commandPaletteItems'

export interface CommandPalettePreviewProps {
  item?: CommandItem
}

function formatDurationMs(ms?: number): string {
  if (!ms || !Number.isFinite(ms)) return ''
  const total = Math.max(0, Math.round(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

export function CommandPalettePreview({ item }: CommandPalettePreviewProps) {
  const st = useShellT()

  if (!item) {
    return (
      <div
        data-testid="command-palette-preview"
        className="hidden h-full items-center justify-center p-4 text-center text-xs text-[var(--ink-3)] md:flex"
      >
        {st('palettePreviewEmpty')}
      </div>
    )
  }

  if (item.track) {
    const { track } = item
    const peaks = (track.waveform_peaks ?? []).slice(0, 48)
    const bars = peaks.length > 0 ? peaks : Array.from({ length: 32 }, (_, i) => 0.25 + ((i * 19) % 70) / 100)
    const coverSrc = track.cover_url
    return (
      <div
        data-testid="command-palette-preview"
        className="hidden flex-col justify-between gap-3 p-3 md:flex"
      >
        <div className="aspect-square w-full max-w-[200px] self-center overflow-hidden rounded-[var(--radius-card,14px)] bg-[var(--bg-well)]">
          {coverSrc ? (
            <img src={coverSrc} alt={track.title} className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-[var(--ink-3)]">
              <Music className="h-8 w-8" />
            </div>
          )}
        </div>
        <div className="space-y-1">
          <div className="truncate text-[13px] font-semibold text-[var(--ink)]">{track.title}</div>
          <div className="truncate text-[11px] text-[var(--ink-2)]">
            {[track.artist, formatDurationMs(track.duration_ms)].filter(Boolean).join(' · ')}
          </div>
          <div className="flex h-7 items-end gap-0.5 pt-1" aria-hidden="true">
            {bars.map((val, idx) => (
              <span
                key={idx}
                className="flex-1 rounded-full bg-[var(--signal)]/75"
                style={{ height: `${Math.max(15, Math.min(100, Math.round(val * 100)))}%` }}
              />
            ))}
          </div>
        </div>
      </div>
    )
  }

  if (item.asset) {
    const { asset } = item
    const isCode =
      asset.blob?.media_kind === 'interactive' ||
      /\.(ts|tsx|js|jsx|py|go|rs|css|json)$/i.test(asset.title || '')
    const textPreview = (asset.summary || asset.note || asset.excerpt || '')
      .split('\n')
      .slice(0, 12)
      .join('\n')
    const imgSrc =
      asset.blob?.media_kind === 'image' ? resolveAssetMediaUrl(asset.id, 'thumb256') : undefined

    return (
      <div
        data-testid="command-palette-preview"
        className="hidden flex-col gap-2.5 p-3 md:flex"
      >
        {asset.blob?.media_kind === 'image' && imgSrc ? (
          <div className="overflow-hidden rounded-[var(--radius-card,14px)] bg-[var(--bg-well)]">
            <img
              src={imgSrc}
              alt={asset.title || asset.id}
              className="max-h-[190px] w-full object-cover"
            />
          </div>
        ) : isCode && textPreview ? (
          <pre className="max-h-[180px] overflow-hidden rounded-[var(--radius-control,10px)] bg-[var(--code-stage)] p-3 font-mono text-[11px] leading-relaxed text-[var(--code-ink)]">
            {textPreview}
          </pre>
        ) : (
          <div className="flex h-20 items-center justify-center rounded-[var(--radius-control,10px)] bg-[var(--bg-well)] text-[var(--ink-3)]">
            <FileText className="h-6 w-6" />
          </div>
        )}
        <div className="space-y-1">
          <div className="truncate text-[13px] font-semibold text-[var(--ink)]">
            {asset.title || asset.id}
          </div>
          {!isCode && textPreview && (
            <p className="line-clamp-4 text-[11px] leading-relaxed text-[var(--ink-2)]">
              {textPreview}
            </p>
          )}
        </div>
      </div>
    )
  }

  if (item.project) {
    const { project } = item
    const docSnippet = project.summary || project.markdown_doc
    return (
      <div data-testid="command-palette-preview" className="hidden flex-col gap-2 p-3 md:flex">
        <div className="flex h-10 w-10 items-center justify-center rounded-[var(--radius-control,10px)] bg-[var(--bg-well)] text-[var(--ink-2)]">
          <Hammer className="h-5 w-5" />
        </div>
        <div className="text-[13px] font-semibold text-[var(--ink)]">{project.title}</div>
        {docSnippet && (
          <p className="line-clamp-6 text-[11px] leading-relaxed text-[var(--ink-2)]">
            {docSnippet}
          </p>
        )}
      </div>
    )
  }

  return (
    <div
      data-testid="command-palette-preview"
      className="hidden flex-col justify-center gap-2 p-4 md:flex"
    >
      <div className="flex h-9 w-9 items-center justify-center rounded-[var(--radius-control,10px)] bg-[var(--bg-well)] text-[var(--ink-2)]">
        <Command className="h-4 w-4" />
      </div>
      <div className="text-[13px] font-semibold text-[var(--ink)]">{item.label}</div>
      {item.hint && <div className="font-mono text-[11px] text-[var(--ink-3)]">{item.hint}</div>}
    </div>
  )
}
