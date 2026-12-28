import { useRef, useState } from 'react'
import { Ellipsis } from 'lucide-react'
import type { TagWithPreviewDTO } from '../../api/endpoints/tags'
import { Part, Sheet } from '../../components/page/Part'
import { useArrowFocus } from '../../components/page/useArrowFocus'
import { useI18n } from '../../i18n'
import { TagName } from './TagFace'
import type { TagPart } from './tagLook'
import { TAG_DRAG, type TagShelfProps } from './TagWall'

/** Tags as an index: the groups on the left, their tags on the right. A tag that is let go over a group belongs to it. */
export function TagIndex({ parts, current, readOnly, onOpen, onMenu, onFile }: TagShelfProps & {
  parts: readonly TagPart[]
  onFile: (key: string, groupId: string) => void
}) {
  const zh = useI18n().locale === 'zh-CN'
  const list = useRef<HTMLDivElement>(null)
  useArrowFocus(list)
  const [over, setOver] = useState<string | null>(null)
  const notes: Record<string, string> = {
    none: readOnly || parts.length < 2 ? '' : zh ? '拖到一个分组上，就放进去。' : 'Drag one onto a group to put it there.',
    own: zh ? '素材的语言和来源网站，收进来时就有。' : 'The language and the site of an asset, set when it came in.',
  }
  return (
    <div ref={list} data-testid="tags-index">
      <Sheet>
        {parts.map((part) => {
          const takes = !readOnly && part.id !== 'own'
          return (
            <Part key={part.id} testId={`tags-part-${part.id}`} count={part.tags.length} note={notes[part.id]} over={over === part.id}
              name={part.color ? <span className="inline-flex items-center gap-2"><i className="weft-dot" style={{ background: part.color }} />{part.name}</span> : part.name}
              onDragOver={(e) => { if (takes && e.dataTransfer.types.includes(TAG_DRAG)) { e.preventDefault(); setOver(part.id) } }}
              onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null) }}
              onDrop={(e) => {
                const key = e.dataTransfer.getData(TAG_DRAG)
                setOver(null)
                if (!takes || !key || part.tags.some((tag) => tag.key === key)) return
                e.preventDefault()
                onFile(key, part.id === 'none' ? '' : part.id)
              }}>
              {part.tags.map((tag) => <TagLine key={tag.key} tag={tag} current={current === tag.key} draggable={takes} onOpen={() => onOpen(tag)} onMenu={(at) => onMenu(tag, at)} />)}
              {!part.tags.length && <p className="weft-part-none">{zh ? '还没有标签。把标签拖到这里。' : 'No tags yet. Drag one here.'}</p>}
            </Part>
          )
        })}
      </Sheet>
    </div>
  )
}

function TagLine({ tag, current, draggable, onOpen, onMenu }: { tag: TagWithPreviewDTO; current: boolean; draggable: boolean; onOpen: () => void; onMenu: (at: { x: number; y: number }) => void }) {
  const zh = useI18n().locale === 'zh-CN'
  const [held, setHeld] = useState(false)
  const pictures = (tag.preview_assets ?? []).filter((asset) => asset.thumb_url).slice(0, 4)
  return (
    <div className="weft-line" data-testid={`tag-row-${tag.key}`} data-current={current || undefined} data-dragging={held || undefined} draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.setData(TAG_DRAG, tag.key)
        e.dataTransfer.setData('text/plain', `#${tag.key}`)
        e.dataTransfer.effectAllowed = 'move'
        setHeld(true)
      }}
      onDragEnd={() => setHeld(false)}
      onContextMenu={(e) => { e.preventDefault(); onMenu({ x: e.clientX, y: e.clientY }) }}>
      <button type="button" data-stop="" className="weft-line-name weft-line-reach" aria-label={tag.key} data-testid={`tag-open-${tag.key}`} onClick={onOpen}><TagName tag={tag} /></button>
      <span className="weft-line-facts">
        {pictures.length > 0 && <span className="weft-tag-thumbs" aria-hidden="true">{pictures.map((asset) => <img key={asset.id} src={asset.thumb_url} alt="" loading="lazy" draggable={false} />)}</span>}
        <span className="min-w-6 justify-end">{tag.count.toLocaleString()}</span>
      </span>
      <span className="weft-line-acts">
        <button type="button" className="weft-icon-btn" data-size="sm" data-testid={`tag-more-${tag.key}`} aria-haspopup="menu" aria-label={`${zh ? '更多' : 'More'} · ${tag.key}`}
          onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); onMenu({ x: box.right - 208, y: box.bottom + 5 }) }}><Ellipsis size={16} /></button>
      </span>
    </div>
  )
}
