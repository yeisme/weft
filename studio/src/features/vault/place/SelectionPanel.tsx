import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { AtSign, Columns2 } from 'lucide-react'
import type { AssetStage } from '../../../api/types.gen'
import { useI18n } from '../../../i18n'
import { day } from '../../../i18n/ago'
import { cachedAssets } from '../../../state/assetLists'
import { queryKeys } from '../../../state/queryClient'
import { useUIStore } from '../../../state/ui'
import { fileSize } from '../FileCard'
import { pictureUrl, resolveAssetMediaKind } from '../media/mediaKind'
import { formatName } from '../objects/objectFacts'
import { Facts } from './Facts'
import { FoldersBlock } from './FoldersBlock'
import { Stars } from './Stars'
import { TagsBlock } from './TagsBlock'
import { useChange } from './useChange'
import './place.css'

const STAGES: readonly AssetStage[] = ['spark', 'curated', 'building', 'realized', 'monetized']
const KINDS: Record<string, [string, string]> = { image: ['张图片', 'pictures'], video: ['个视频', 'videos'], audio: ['段音频', 'sounds'], document: ['份文档', 'documents'], interactive: ['个网页', 'pages'] }

/** A reference the Agent's box shows by name. */
const mention = (a: { id: string; title: string }) => `@[${(a.title || a.id).replace(/[\r\n[\]]+/g, ' ').trim()}](weft://asset/${a.id})`

/** Assets by their id, as the lists on screen know them. */
function useKnownAssets(ids: readonly string[]) {
  const qc = useQueryClient()
  const lists = { queryKey: queryKeys.vaultAssetsAll }
  const watch = useCallback((tell: () => void) => qc.getQueryCache().subscribe(tell), [qc])
  const changed = useSyncExternalStore(watch, () => Math.max(0, ...qc.getQueryCache().findAll(lists).map((query) => query.state.dataUpdatedAt)))
  return useMemo(() => {
    const byId = new Map(cachedAssets(qc).map((asset) => [asset.id, asset]))
    return ids.flatMap((id) => byId.get(id) ?? [])
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `changed` says that the cache holds something else now
  }, [changed, ids, qc])
}

const tally = <T,>(items: readonly T[], of: (item: T) => string) => {
  const found = new Map<string, number>()
  for (const item of items) found.set(of(item), (found.get(of(item)) ?? 0) + 1)
  return [...found].sort((a, b) => b[1] - a[1])
}

/** Several things are picked: what they are together, and what they have in common. A change here goes to all of them, as one step. */
export function SelectionPanel({ ids, readOnly, onFilterByTag }: { ids: readonly string[]; readOnly: boolean; onFilterByTag: (tag: string) => void }) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const change = useChange()
  const assets = useKnownAssets(ids)
  const pictures = assets.flatMap((asset) => pictureUrl(asset) ?? []).slice(0, 4)
  const kinds = tally(assets, (a) => resolveAssetMediaKind(a)).map(([kind, n]) => (zh ? `${n} ${KINDS[kind]?.[0] ?? '个'}` : `${n} ${KINDS[kind]?.[1] ?? 'items'}`))
  const size = assets.reduce((sum, asset) => sum + (asset.blob?.size ?? 0), 0)
  const same = <T,>(of: (a: (typeof assets)[number]) => T) => (assets.length && assets.every((a) => of(a) === of(assets[0])) ? of(assets[0]) : undefined)
  const added = assets.map((a) => a.created_at).sort()
  const rating = same((a) => a.rating)
  const stage = same((a) => a.stage)
  return (
    <div data-testid="selection-panel" className="weft-panel @container">
      <div className="weft-pile" data-count={pictures.length} aria-hidden="true">
        {pictures.map((src, i) => <img key={src} src={src} alt="" style={{ '--i': i } as React.CSSProperties} />)}
        {!pictures.length && <b>{ids.length}</b>}
      </div>
      <h2 className="weft-panel-name">{zh ? `已选 ${ids.length} 项` : `${ids.length} selected`}</h2>
      <p className="weft-panel-sub">{[...kinds, size ? fileSize(size) : ''].filter(Boolean).join(' · ')}</p>
      <div className="weft-panel-acts">
        <Stars value={rating ?? 0} readOnly={readOnly} onRate={(next) => void change(ids, { rating: next }, zh ? `评分 ${next} 星` : `Rate ${next} stars`, true)} />
        <span>
          <button type="button" className="weft-icon-btn" aria-label={zh ? '并排对照' : 'Compare'} title={zh ? '并排对照' : 'Compare'} onClick={() => useUIStore.getState().openAssetComparison(assets)}><Columns2 size={16} strokeWidth={1.8} /></button>
          <button type="button" className="weft-icon-btn" aria-label={zh ? '一起交给 Agent' : 'Give them to the Agent'} title={zh ? '一起交给 Agent' : 'Give them to the Agent'} onClick={() => assets[0] && useUIStore.getState().sendAssetToAgent(assets[0].id, assets.map(mention).join(' '))}><AtSign size={16} strokeWidth={1.8} /></button>
        </span>
      </div>
      <div className="weft-panel-card">
        <TagsBlock assets={assets} readOnly={readOnly} onFilter={onFilterByTag} />
        <FoldersBlock assets={assets} readOnly={readOnly} />
        <section>
          <h3>{zh ? '状态' : 'Status'}</h3>
          <div role="group" aria-label={t('inspector.stage')} className="weft-seg weft-seg-wide">
            {STAGES.map((value) => <button key={value} type="button" aria-pressed={stage === value} disabled={readOnly} onClick={() => void change(ids, { stage: value }, t(`stage.${value}` as const), true)}>{t(`stage.${value}` as const)}</button>)}
          </div>
        </section>
      </div>
      <Facts rows={[
        [zh ? '格式' : 'Formats', tally(assets, formatName).slice(0, 4).map(([name, n]) => (n > 1 ? `${name} ${n}` : name)).join(zh ? '、' : ', ')],
        [zh ? '收入时间' : 'Added', added.length ? [...new Set([day(added[0], zh), day(added.at(-1), zh)])].join(zh ? ' 至 ' : ' to ') : ''],
      ]} />
    </div>
  )
}
