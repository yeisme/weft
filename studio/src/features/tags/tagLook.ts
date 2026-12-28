import type { TagWithPreviewDTO } from '../../api/endpoints/tags'
import type { TagGroupDTO } from '../../api/types.gen'
import { isOwnTag } from '../vault/place/tagWords'

export type TagSort = 'usage' | 'name'
export type TagView = 'gallery' | 'table'

/** `#design` and `tag:design` are both the tag `design`. */
export const tagWord = (text: string) => text.trim().replace(/^#/, '').replace(/^tag:/i, '').trim()

/** Worth a look when tidying: only one thing has it. What Weft sets by itself is not for anybody to tidy. */
export const isRare = (tag: TagWithPreviewDTO) => tag.count <= 1 && isOwnTag(tag.key)

/** `kind` is `all`, `pinned`, `orphans` or the id of a group. What Weft sets by itself comes last. */
export function shownTags(tags: readonly TagWithPreviewDTO[], kind: string, words: string, sort: TagSort): TagWithPreviewDTO[] {
  const wanted = tagWord(words).toLowerCase()
  const fits = (tag: TagWithPreviewDTO) => kind === 'all' || (kind === 'pinned' ? tag.pinned : kind === 'orphans' ? isRare(tag) : tag.group_id === kind)
  return tags
    .filter((tag) => fits(tag) && (!wanted || tag.key.toLowerCase().includes(wanted)))
    .sort((a, b) => Number(isOwnTag(b.key)) - Number(isOwnTag(a.key)) || Number(b.pinned) - Number(a.pinned) || (sort === 'usage' ? b.count - a.count : 0) || a.key.localeCompare(b.key, 'zh-CN'))
}

export interface TagPart {
  /** The id of its group, `none` for tags without one, `own` for those Weft sets by itself. */
  id: string
  name: string
  color?: string
  tags: TagWithPreviewDTO[]
}

/** The same tags under the names of their groups. `empty` keeps groups without a tag, because something can be put there. */
export function tagParts(tags: readonly TagWithPreviewDTO[], groups: readonly TagGroupDTO[], names: { none: string; own: string }, empty: boolean): TagPart[] {
  const known = new Set(groups.map((group) => group.id))
  const own = tags.filter((tag) => isOwnTag(tag.key))
  return [
    ...groups.map((group) => ({ id: group.id, name: group.name, color: group.color, tags: own.filter((tag) => tag.group_id === group.id) })).filter((part) => empty || part.tags.length),
    { id: 'none', name: names.none, tags: own.filter((tag) => !tag.group_id || !known.has(tag.group_id)) },
    { id: 'own', name: names.own, tags: tags.filter((tag) => !isOwnTag(tag.key)) },
  ].filter((part) => part.id !== 'none' && part.id !== 'own' ? true : part.tags.length > 0)
}

const KEY = 'weft-tags-view'
export const keptView = (): TagView => { try { return localStorage.getItem(KEY) === 'table' ? 'table' : 'gallery' } catch { return 'gallery' } }
export const keepView = (view: TagView) => { try { localStorage.setItem(KEY, view) } catch { /* works without */ } }
