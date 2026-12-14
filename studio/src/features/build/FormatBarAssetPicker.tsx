import { Film, FileText, Image as ImageIcon, Music, RefreshCw, Search, Sparkles, X } from 'lucide-react'
import type { MediaKind } from '../../api/types.gen'
import { SegmentedPill } from '../../components/ui/SegmentedPill'

export interface AssetPickerItem {
  id: string
  title: string
  mediaKind?: MediaKind
  thumbUrl?: string
  summary?: string
}

export function MediaFallbackIcon({ kind }: { kind?: MediaKind }) {
  if (kind === 'image') return <ImageIcon className="h-3.5 w-3.5 text-[var(--ink-3)]" />
  if (kind === 'video') return <Film className="h-3.5 w-3.5 text-[var(--ink-3)]" />
  if (kind === 'audio') return <Music className="h-3.5 w-3.5 text-[var(--ink-3)]" />
  if (kind === 'interactive') return <Sparkles className="h-3.5 w-3.5 text-[var(--ink-3)]" />
  return <FileText className="h-3.5 w-3.5 text-[var(--ink-3)]" />
}

/**
 * Presentational body of the format bar's asset picker (search + project/vault tabs + option
 * list). Extracted so `MarkdownFormatBar` stays under the M18 line budget.
 */
export function FormatBarAssetPicker({
  search,
  onSearchChange,
  tab,
  onTabChange,
  projectCount,
  items,
  brokenThumbs,
  onThumbError,
  onPick,
  unavailable,
  onRetry,
  labels,
}: {
  search: string
  onSearchChange: (next: string) => void
  tab: 'project' | 'vault'
  onTabChange: (next: 'project' | 'vault') => void
  projectCount: number
  items: AssetPickerItem[]
  brokenThumbs: Record<string, boolean>
  onThumbError: (id: string) => void
  onPick: (id: string, title: string) => void
  unavailable: boolean
  onRetry: () => void
  labels: { search: string; tabProject: string; tabVault: string; empty: string; error: string; retry: string }
}) {
  return (
    <>
      <div className="mb-2 flex items-center gap-1.5">
        <div className="flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 focus-within:border-[var(--line-strong)]">
          <Search className="h-3 w-3 shrink-0 text-[var(--ink-3)]" />
          <input
            autoFocus
            data-testid="md-asset-picker-search"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={labels.search}
            className="min-w-0 flex-1 bg-transparent text-[11px] text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
          />
          {search && (
            <button type="button" onClick={() => onSearchChange('')} className="text-[var(--ink-3)] hover:text-[var(--ink)] cursor-pointer">
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
        <SegmentedPill
          size="xs"
          value={tab}
          onChange={onTabChange}
          options={[
            { value: 'project', label: labels.tabProject, count: projectCount, testId: 'md-asset-tab-project' },
            { value: 'vault', label: labels.tabVault, testId: 'md-asset-tab-vault' },
          ]}
        />
      </div>

      <div className="max-h-60 space-y-1 overflow-y-auto pr-0.5">
        {unavailable ? (
          <div
            data-testid="md-asset-picker-error"
            role="status"
            className="flex flex-col items-center gap-2 rounded-[var(--radius-control)] bg-[var(--danger-bg)] px-3 py-5 text-center text-[11px] text-[var(--ink-2)]"
          >
            <span>{labels.error}</span>
            <button
              type="button"
              data-testid="md-asset-picker-retry"
              onClick={onRetry}
              className="inline-flex items-center gap-1 font-medium text-[var(--signal)] hover:underline cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" />
              {labels.retry}
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-[var(--radius-control)] bg-[var(--bg-well)] px-3 py-5 text-center text-[11px] text-[var(--ink-3)]">
            {labels.empty}
          </div>
        ) : (
          items.map((item) => {
            const showImg =
              Boolean(item.thumbUrl) &&
              !brokenThumbs[item.id] &&
              (item.mediaKind === 'image' || item.mediaKind === 'video' || !item.mediaKind)
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`md-asset-option-${item.id}`}
                onClick={() => onPick(item.id, item.title)}
                className="flex w-full items-center gap-2.5 rounded-[10px] border border-transparent p-1.5 text-left transition-colors hover:border-[var(--line)] hover:bg-[var(--bg-surface)] cursor-pointer"
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-[7px] border border-[var(--line)] bg-[var(--bg-rail)]">
                  {showImg ? (
                    <img src={item.thumbUrl} alt={item.title} onError={() => onThumbError(item.id)} className="h-full w-full object-cover" />
                  ) : (
                    <MediaFallbackIcon kind={item.mediaKind} />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-medium text-[var(--ink)]">{item.title}</div>
                  {item.summary && <div className="truncate text-[10px] text-[var(--ink-3)]">{item.summary}</div>}
                </div>
              </button>
            )
          })
        )}
      </div>
    </>
  )
}
