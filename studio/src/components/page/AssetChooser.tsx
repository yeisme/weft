import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { FileText, ImagePlus, Search, X } from 'lucide-react'
import { listAssets, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { pictureUrl } from '../../features/vault/media/mediaKind'
import { KindMark } from '../../features/vault/objects/KindMark'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { Modal } from '../ui/Modal'

interface Choosing {
  chosen: readonly string[]
  onChange: (ids: string[]) => void
  /** One at a time: the next one takes the place of the last. */
  single?: boolean
}

/** The library as small pictures to choose from, found by typing. */
export function AssetChooser({ chosen, onChange, single = false }: Choosing) {
  const zh = useI18n().locale === 'zh-CN'
  const [words, setWords] = useState('')
  const params = { q: words.trim() || undefined, limit: 30 }
  const { data, isPending } = useQuery({ queryKey: queryKeys.vaultAssets(params), queryFn: ({ signal }) => listAssets(params, signal), placeholderData: keepPreviousData, staleTime: 20_000 })
  const items = data?.items ?? []
  const toggle = (id: string) => onChange(chosen.includes(id) ? chosen.filter((other) => other !== id) : single ? [id] : [...chosen, id])
  return (
    <div className="grid gap-3">
      <Input size="lg" autoFocus leadingIcon={<Search size={15} />} aria-label={zh ? '找素材' : 'Find assets'} placeholder={zh ? '按名字、标签或内容找' : 'Find by name, tag or content'} data-testid="asset-chooser-search" value={words} onChange={(e) => setWords(e.target.value)} />
      <div className="weft-chooser" role="group" aria-label={zh ? '素材' : 'Assets'}>
        {items.map((asset) => {
          const picture = pictureUrl(asset)
          return (
            <button key={asset.id} type="button" className="weft-sample" aria-pressed={chosen.includes(asset.id)} title={asset.title} data-testid={`choose-${asset.id}`} onClick={() => toggle(asset.id)}>
              <span className="weft-chooser-face">{picture ? <img src={picture} alt="" loading="lazy" /> : <KindMark asset={asset} size={20} />}</span>
              <span className="weft-sample-name"><span className="truncate">{asset.title}</span></span>
            </button>
          )
        })}
        {!items.length && !isPending && <p className="weft-part-none">{words.trim() ? (zh ? '没有找到' : 'Nothing found') : zh ? '素材库还是空的' : 'The library is empty'}</p>}
      </div>
    </div>
  )
}

/** One that is chosen. What has no picture is told by its sign and its name. */
function Chosen({ id, asset, onRemove }: { id: string; asset?: AssetDTO; onRemove?: () => void }) {
  const zh = useI18n().locale === 'zh-CN'
  const [lost, setLost] = useState(false)
  const picture = asset ? pictureUrl(asset) : resolveAssetMediaUrl(id, 'thumb256')
  return (
    <span className="weft-chosen-asset" title={asset?.title}>
      {picture && !lost ? <img src={picture} alt={asset?.title ?? ''} loading="lazy" onError={() => setLost(true)} />
        : <span>{asset ? <KindMark asset={asset} size={16} /> : <FileText size={16} strokeWidth={1.7} aria-hidden="true" />}{asset && <small>{asset.title}</small>}</span>}
      {onRemove && <button type="button" className="weft-icon-btn" data-size="sm" aria-label={`${zh ? '去掉' : 'Take out'}${asset ? ` · ${asset.title}` : ''}`} onClick={onRemove}><X size={13} /></button>}
    </span>
  )
}

/** What something is about, with the way to choose others. */
export function AssetField({ label, chosen, onChange, single, known = [], readOnly = false }: Choosing & {
  label: string
  readOnly?: boolean
  /** Assets that are at hand, to tell those without a picture apart. */
  known?: readonly AssetDTO[]
}) {
  const zh = useI18n().locale === 'zh-CN'
  const [draft, setDraft] = useState<string[] | null>(null)
  return (
    <div className="flex flex-wrap items-center gap-2 py-1.5 max-md:gap-x-4 max-md:gap-y-5 max-md:pt-3">
      {chosen.map((id) => (
        <Chosen key={id} id={id} asset={known.find((asset) => asset.id === id)} onRemove={readOnly ? undefined : () => onChange(chosen.filter((other) => other !== id))} />
      ))}
      {!readOnly && <button type="button" className="weft-tool md:-ml-2.5" onClick={() => setDraft([...chosen])}><ImagePlus size={16} strokeWidth={1.8} /><span>{zh ? '选素材' : 'Choose assets'}</span></button>}
      {draft && (
        <Modal open onClose={() => setDraft(null)} title={label} widthClass="max-w-2xl">
          <AssetChooser chosen={draft} onChange={setDraft} single={single} />
          <div className="mt-4 flex justify-end gap-2">
            <Button onClick={() => setDraft(null)}>{zh ? '取消' : 'Cancel'}</Button>
            <Button variant="primary" onClick={() => { onChange(draft); setDraft(null) }}>{zh ? '选好了' : 'Done'}</Button>
          </div>
        </Modal>
      )}
    </div>
  )
}
