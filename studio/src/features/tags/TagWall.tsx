import { useRef, useState } from 'react'
import type { TagWithPreviewDTO } from '../../api/endpoints/tags'
import { Plate } from '../../components/page/Plate'
import { useArrowFocus } from '../../components/page/useArrowFocus'
import { useI18n } from '../../i18n'
import { TagFace, TagName } from './TagFace'

/** What a tag is held as while it is dragged. */
export const TAG_DRAG = 'application/x-weft-tag-key'

export interface TagShelfProps {
  readOnly: boolean
  /** The tag that is open in the details. */
  current?: string
  onOpen: (tag: TagWithPreviewDTO) => void
  onMenu: (tag: TagWithPreviewDTO, at: { x: number; y: number }) => void
}

/** Tags as what has them. One that is let go over another asks whether the two become one. */
export function TagWall({ tags, groupNames, current, readOnly, onOpen, onMenu, onMerge }: TagShelfProps & {
  tags: readonly TagWithPreviewDTO[]
  groupNames: ReadonlyMap<string, string>
  onMerge: (source: string, target: string) => void
}) {
  const zh = useI18n().locale === 'zh-CN'
  const wall = useRef<HTMLDivElement>(null)
  useArrowFocus(wall)
  const [held, setHeld] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  return (
    <div ref={wall} className="weft-wall" data-cols="4" data-testid="tags-gallery-grid">
      {tags.map((tag) => (
        <Plate key={tag.key} testId={`tag-gallery-card-${tag.key}`} openTestId={`tag-open-${tag.key}`} moreTestId={`tag-more-${tag.key}`} current={current === tag.key}
          name={<TagName tag={tag} />} words={tag.key} face={<TagFace tag={tag} />}
          facts={[zh ? `${tag.count} 个素材` : `${tag.count} ${tag.count === 1 ? 'asset' : 'assets'}`, groupNames.get(tag.group_id ?? '')].filter(Boolean).join(' · ')}
          onOpen={() => onOpen(tag)} onMenu={(at) => onMenu(tag, at)}
          draggable={!readOnly}
          onDragStart={(e) => {
            if (readOnly) return
            e.dataTransfer.setData(TAG_DRAG, tag.key)
            e.dataTransfer.setData('text/plain', `#${tag.key}`)
            e.dataTransfer.effectAllowed = 'move'
            setHeld(tag.key)
          }}
          onDragEnd={() => { setHeld(null); setOver(null) }}
          onDragOver={(e) => {
            if (readOnly || held === tag.key || !e.dataTransfer?.types.includes(TAG_DRAG)) return
            e.preventDefault()
            if (over !== tag.key) setOver(tag.key)
          }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null) }}
          onDrop={(e) => {
            const source = e.dataTransfer?.getData(TAG_DRAG)
            setHeld(null)
            setOver(null)
            if (readOnly || !source || source === tag.key) return
            e.preventDefault()
            onMerge(source, tag.key)
          }}>
          {over === tag.key && <p className="weft-plate-drop" data-testid={`tag-drop-overlay-${tag.key}`}>{zh ? `松开合并到 ${tag.key}` : `Let go to merge into ${tag.key}`}</p>}
        </Plate>
      ))}
    </div>
  )
}
