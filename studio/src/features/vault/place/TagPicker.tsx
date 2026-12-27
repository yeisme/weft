import { useMemo, type RefObject } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Tag } from 'lucide-react'
import { listTags } from '../../../api/endpoints/tags'
import { formatTagLabel } from '../../../api/endpoints/vault'
import type { AssetDTO } from '../../../api/types.gen'
import { Picker, type PickOption } from '../../../components/ui/Picker'
import { useI18n } from '../../../i18n'
import { queryKeys } from '../../../state/queryClient'
import { isOwnTag } from './tagWords'
import { useChange } from './useChange'

/** How many of these carry each tag. Those that Weft sets by itself are left out. */
export function taggedBy(assets: readonly AssetDTO[]): Map<string, number> {
  const found = new Map<string, number>()
  for (const asset of assets) for (const label of new Set((asset.tags ?? []).map(formatTagLabel))) if (isOwnTag(label)) found.set(label, (found.get(label) ?? 0) + 1)
  return found
}

/** Puts tags on what is picked and takes them off again, each as one step to undo. */
export function useTagging(assets: readonly AssetDTO[]) {
  const zh = useI18n().locale === 'zh-CN'
  const change = useChange()
  const ids = assets.map((a) => a.id)
  return {
    add: (tags: readonly string[]) => change(ids, { add_tags: [...tags] }, zh ? `加标签 ${tags.join('、')}` : `Tag ${tags.join(', ')}`, true),
    drop: (tag: string) => change(ids, { remove_tags: [tag] }, zh ? `去掉标签 ${tag}` : `Untag ${tag}`, true),
  }
}

interface TagPickerProps {
  open: boolean
  assets: readonly AssetDTO[]
  anchorRef: RefObject<HTMLElement | null>
  onClose: () => void
  side?: 'bottom' | 'top'
  testId?: string
  /** Who writes them down, when it is not the library itself. */
  tagging?: { add: (tags: readonly string[]) => unknown; drop: (tag: string) => unknown }
}

/** The tags that are there, the most used first. It stays open, because one tag seldom comes alone. */
export function TagPicker({ open, assets, anchorRef, onClose, side, testId = 'tag-picker', tagging }: TagPickerProps) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const own = useTagging(assets)
  const { add, drop } = tagging ?? own
  const all = useQuery({ queryKey: queryKeys.tags, queryFn: ({ signal }) => listTags(signal), enabled: open, staleTime: 30_000, retry: false })
  const options = useMemo(() => {
    if (!open) return []
    const counts = taggedBy(assets)
    return (all.data?.items ?? [])
      .map((tag) => ({ label: formatTagLabel(tag), count: tag.count, color: tag.color }))
      .filter(({ label }) => isOwnTag(label))
      .sort((a, b) => b.count - a.count)
      .map(({ label, count, color }): PickOption => {
        const n = counts.get(label) ?? 0
        return { id: label, label, hint: count, icon: <Tag size={14} strokeWidth={1.8} style={color ? { color } : undefined} />, has: !n ? undefined : n === assets.length ? 'all' : 'some' }
      })
  }, [all.data, assets, open])
  return (
    <Picker open={open} anchorRef={anchorRef} onClose={onClose} name="tags" label={zh ? '加标签' : 'Add tags'} testId={testId} side={side} stay
      placeholder={zh ? '找标签，或输入新的' : 'Find a tag, or type a new one'} empty={all.isPending ? t('common.loading') : zh ? '还没有标签，输入一个' : 'No tags yet. Type one.'}
      options={options} onPick={(o) => void (o.has === 'all' ? drop(o.id) : add([o.id]))} onCreate={(name) => void add([name])} />
  )
}
