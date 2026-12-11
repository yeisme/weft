import { useEffect, useMemo, useRef } from 'react'
import { Globe } from 'lucide-react'
import type { ProjectAssetLinkDTO } from '../../api/types.gen'
import { useDocsT } from '../../i18n/m18DocsCopy'
import { formatReadableWeftRef } from './markdownTokens'

/**
 * #30 `/bookmark` picker — lists only web clips (`source_type === 'web'`) linked to the project.
 * Choosing one inserts a standalone `@[Title](weft://asset/<id>)` reference on its own block; when
 * nothing qualifies it shows a gentle hint to clip the page first (M18 adds no unfurl API).
 */
export function BookmarkPicker({
  assets,
  onPick,
  onCancel,
}: {
  assets: ProjectAssetLinkDTO[]
  onPick: (snippet: string) => void
  onCancel: () => void
}) {
  const dt = useDocsT()
  const listRef = useRef<HTMLDivElement>(null)
  const clips = useMemo(
    () =>
      assets
        .filter((link) => link.asset?.source_type === 'web')
        .map((link) => ({ id: link.asset_id, title: link.asset?.title?.trim() || link.asset_id, url: link.asset?.source_url })),
    [assets],
  )

  useEffect(() => {
    listRef.current?.querySelector<HTMLButtonElement>('[role="option"]')?.focus()
  }, [])

  return (
    <div
      ref={listRef}
      data-testid="bookmark-picker"
      role="listbox"
      aria-label={dt('bookmarkPickTitle')}
      className="rounded-[10px] border border-[var(--line)] bg-[var(--bg-canvas)] p-1.5"
    >
      <div className="mb-1 flex items-center justify-between px-1.5">
        <span className="text-[10px] font-semibold tracking-wide text-[var(--ink-3)]">{dt('bookmarkPickTitle')}</span>
        <button
          type="button"
          data-testid="bookmark-picker-cancel"
          onClick={onCancel}
          className="rounded-[var(--radius-chip)] px-1.5 py-0.5 text-[10px] text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
        >
          {dt('restoreConfirmCancel')}
        </button>
      </div>
      {clips.length === 0 ? (
        <p data-testid="bookmark-picker-empty" className="px-2 py-3 text-[11px] leading-relaxed text-[var(--ink-3)]">
          {dt('bookmarkPickEmpty')}
        </p>
      ) : (
        <ul className="max-h-44 space-y-0.5 overflow-y-auto">
          {clips.map((clip) => (
            <li key={clip.id}>
              <button
                type="button"
                role="option"
                aria-selected={false}
                data-testid={`bookmark-option-${clip.id}`}
                onClick={() => {
                  onPick(formatReadableWeftRef('asset', clip.id, clip.title))
                  onCancel()
                }}
                className="flex w-full items-center gap-2 rounded-[8px] px-2 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] bg-[var(--bg-surface)] text-[var(--ink-3)]">
                  <Globe className="h-3 w-3" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium text-[var(--ink)]">{clip.title}</span>
                  <span className="block truncate font-mono text-[10px] text-[var(--ink-3)]">
                    {clip.url?.replace(/^https?:\/\//, '')}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-1 border-t border-[var(--line)] px-2 pt-1.5 text-[10px] leading-snug text-[var(--ink-3)]">
        {dt('bookmarkClipHint')}
      </p>
    </div>
  )
}
