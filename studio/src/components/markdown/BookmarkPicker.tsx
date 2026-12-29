import { useEffect, useMemo, useRef } from 'react'
import { Globe } from 'lucide-react'
import type { ProjectAssetLinkDTO } from '../../api/types.gen'
import { useDocsT } from '../../i18n/m18DocsCopy'
import { hostOf } from './BookmarkBlock'
import './caretMenu.css'
import { formatReadableWeftRef } from './markdownTokens'

/**
 * What `/bookmark` offers (#30): the saved web pages (`source_type === 'web'`) linked to this document. The chosen one is put in as a
 * standalone `@[Title](weft://asset/<id>)` on a line of its own.
 */
export function BookmarkPicker({ assets, onPick, onCancel }: {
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
    <div ref={listRef} data-testid="bookmark-picker" role="listbox" aria-label={dt('bookmarkPickTitle')}>
      <div className="weft-caret-title">{dt('bookmarkPickTitle')}</div>
      {clips.length === 0 ? <div data-testid="bookmark-picker-empty" className="weft-caret-none">{dt('bookmarkPickEmpty')}</div> : (
        <div className="weft-caret-list">
          {clips.map((clip) => (
            <button
              key={clip.id} type="button" role="option" aria-selected={false} data-testid={`bookmark-option-${clip.id}`} className="weft-menu-row"
              onClick={() => {
                onPick(formatReadableWeftRef('asset', clip.id, clip.title))
                onCancel()
              }}
            >
              <Globe size={15} strokeWidth={1.8} aria-hidden="true" />
              <span className="weft-caret-name">{clip.title}</span>
              <span className="weft-caret-hint" data-end="">{hostOf(clip.url)}</span>
            </button>
          ))}
        </div>
      )}
      <div className="weft-caret-foot">
        <span>{clips.length > 0 && dt('bookmarkClipHint')}</span>
        <button type="button" data-testid="bookmark-picker-cancel" onClick={onCancel} className="weft-tool" style={{ height: 26, paddingInline: 10, fontSize: 12 }}>{dt('restoreConfirmCancel')}</button>
      </div>
    </div>
  )
}
