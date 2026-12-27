import type { ReactNode } from 'react'
import { ExternalLink } from 'lucide-react'
import type { AssetTagSuggestionDTO, TagGroupSuggestionDTO, TagMergeSuggestionDTO } from '../../api/endpoints/tags'
import { CheckFace } from '../../components/ui/Checkbox'
import type { TagsAiCopyKey } from './tagsAiCopy'

export type TagsAiT = (key: TagsAiCopyKey, params?: Record<string, string | number>) => string

interface Choosing<T> {
  items: readonly T[]
  isChecked: (id: string) => boolean
  onToggle: (id: string) => void
  onToggleAll: (ids: string[], all: boolean) => void
  t: TagsAiT
}

/** One kind of proposal: what it is, how much of it, and a word that takes all or none. */
function Proposals<T extends { id: string }>({ items, isChecked, onToggleAll, t, name, count, testId, row }: Omit<Choosing<T>, 'onToggle'> & { name: string; count: string; testId: string; row: (item: T) => ReactNode }) {
  if (!items.length) return null
  const all = items.every((item) => isChecked(item.id))
  return (
    <section aria-labelledby={`${testId}-title`}>
      <header className="weft-tidy-head">
        <h3 id={`${testId}-title`}>{name}</h3>
        <small data-testid={`${testId}-count`}>{count}</small>
        <button type="button" className="weft-tool" data-testid={`${testId}-toggle-all`} onClick={() => onToggleAll(items.map((item) => item.id), all)}>{t(all ? 'tagsAi.clearAll' : 'tagsAi.selectAll')}</button>
      </header>
      <div data-testid={`${testId}-list`}>{items.map(row)}</div>
    </section>
  )
}

/** The whole line ticks. What leads elsewhere stands beside the label and not in it. */
function Proposal({ testId, checked, label, facts, beside, onToggle, children }: { testId: string; checked: boolean; label: string; facts?: string; beside?: ReactNode; onToggle: () => void; children: ReactNode }) {
  return (
    <div className="weft-line" data-tall="" data-off={checked ? undefined : ''}>
      <label className="weft-tidy-row" data-testid={testId} data-checked={checked ? 'true' : 'false'}>
        <input type="checkbox" className="peer sr-only" checked={checked} aria-label={label} onChange={onToggle} />
        <CheckFace />
        <span className="weft-line-words">{children}</span>
        {facts && <span className="weft-line-facts">{facts}</span>}
      </label>
      {beside}
    </div>
  )
}

/** Tags that belong together, under a name of their own or under one that is there already. */
export function GroupSection({ items, onToggle, t, ...rest }: Choosing<TagGroupSuggestionDTO>) {
  return (
    <Proposals {...rest} t={t} items={items} testId="tag-auto-classify-groups" name={t('tagsAi.groupsTitle')} count={t('tagsAi.groupsCount', { count: items.length, tags: items.reduce((n, group) => n + group.tag_keys.length, 0) })}
      row={(group) => (
        <Proposal key={group.id} testId={`tag-auto-classify-group-${group.id}`} checked={rest.isChecked(group.id)} onToggle={() => onToggle(group.id)} label={t('tagsAi.groupAria', { name: group.name })} facts={t('tagsAi.assets', { count: group.asset_count })}>
          <b><i className="weft-dot mr-2 inline-block" style={{ background: group.color }} />{group.name}<em>{group.existing_name ? t('tagsAi.groupReuse', { name: group.existing_name }) : t('tagsAi.groupCreate')}</em></b>
          <span className="weft-tidy-words">{group.tag_keys.map((key) => <span key={key}>{key}</span>)}</span>
        </Proposal>
      )} />
  )
}

/** Tags that say the same: what goes, and what it becomes. */
export function MergeSection({ items, onToggle, kindLabel, t, ...rest }: Choosing<TagMergeSuggestionDTO> & { kindLabel: (kind: string) => string }) {
  return (
    <Proposals {...rest} t={t} items={items} testId="tag-auto-classify-merges" name={t('tagsAi.mergesTitle')} count={t('tagsAi.mergesCount', { count: items.length, affected: items.reduce((n, merge) => n + merge.affected, 0) })}
      row={(merge) => (
        <Proposal key={merge.id} testId={`tag-auto-classify-merge-${merge.id}`} checked={rest.isChecked(merge.id)} onToggle={() => onToggle(merge.id)} label={t('tagsAi.mergeAria', { sources: merge.sources.join(', '), target: merge.target })} facts={t('tagsAi.assets', { count: merge.affected })}>
          <span className="weft-tidy-words">{merge.sources.map((key) => <s key={key}>{key}</s>)}<span aria-hidden="true">→</span><b>{merge.target}</b><small>{kindLabel(merge.kind)}</small></span>
        </Proposal>
      )} />
  )
}

/** Assets without a tag, with the tags that would fit. */
export function AssetSection({ items, onToggle, onOpenAsset, t, ...rest }: Choosing<AssetTagSuggestionDTO> & { onOpenAsset: (assetId: string) => void }) {
  return (
    <Proposals {...rest} t={t} items={items} testId="tag-auto-classify-assets" name={t('tagsAi.assetsTitle')} count={t('tagsAi.assetsCount', { count: items.length, tags: items.reduce((n, asset) => n + asset.tags.length, 0) })}
      row={(asset) => (
        <Proposal key={asset.id} testId={`tag-auto-classify-asset-${asset.asset_id}`} checked={rest.isChecked(asset.id)} onToggle={() => onToggle(asset.id)} label={t('tagsAi.assetAria', { title: asset.title || asset.asset_id })}
          beside={<button type="button" className="weft-icon-btn -mr-1.5" data-size="sm" aria-label={t('tagsAi.assetOpen')} title={t('tagsAi.assetOpen')} onClick={() => onOpenAsset(asset.asset_id)}><ExternalLink size={14} strokeWidth={1.8} /></button>}>
          <b>{asset.title || asset.asset_id}</b>
          <span className="weft-tidy-words">{asset.tags.map((key) => <span key={key}>+ {key}</span>)}</span>
        </Proposal>
      )} />
  )
}
