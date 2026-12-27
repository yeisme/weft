import { useLayoutEffect, useRef, useState } from 'react'
import { Check, Plus, SkipForward, Trash2, Undo2 } from 'lucide-react'
import { resolveAssetMediaUrl } from '../../../api/endpoints/vault'
import type { AssetDTO } from '../../../api/types.gen'
import { useIsMobile } from '../../../app/useIsMobile'
import { Button } from '../../../components/ui/Button'
import { Modal } from '../../../components/ui/Modal'
import { PickList } from '../../../components/ui/Picker'
import { useElementWidth } from '../../../components/ui/useElementWidth'
import { useI18n } from '../../../i18n'
import { isEditableTarget } from '../editable'
import { useFolderOptions } from '../folders/FolderPicker'
import { useFolderActions } from '../folders/useFolderActions'
import { pictureUrl } from '../media/mediaKind'
import { labelFacts } from '../objects/objectFacts'
import { objectKind, objectRatio } from '../objects/objectKind'
import { ObjectThing } from '../objects/ObjectThing'
import { Stars } from '../place/Stars'
import { taggedBy, TagPicker } from '../place/TagPicker'
import { useSorting, type Fate } from './useSorting'
import './sorting.css'

/** The thing itself, as large as there is room for. A film can be watched before somebody decides. */
function Thing({ asset, leaving }: { asset: AssetDTO; leaving: Fate | null }) {
  const isMobile = useIsMobile()
  const [stage, width] = useElementWidth<HTMLDivElement>()
  const [tall] = useState(() => (isMobile ? 220 : Math.max(220, Math.min(430, window.innerHeight - 330))))
  const kind = objectKind(asset)
  const ratio = objectRatio(asset, kind)
  const height = Math.round(Math.min(tall, width / ratio))
  const plays = kind === 'video' && (!asset.blob?.format || Boolean(asset.display_url))
  return (
    <div ref={stage} className="weft-sorting-stage" style={{ minHeight: tall }}>
      <div key={asset.id} data-testid={`sorting-${asset.id}`} data-leaving={leaving ?? undefined} className="weft-sorting-thing" style={{ width: Math.round(height * ratio), height, '--h': `${height}px` } as React.CSSProperties}>
        {plays ? <video src={asset.display_url || asset.content_url || resolveAssetMediaUrl(asset.id, 'original')} poster={pictureUrl(asset, 'preview1024')} controls muted playsInline preload="metadata" /> : <ObjectThing asset={asset} kind={kind} height={height} />}
      </div>
    </div>
  )
}

/** What lies loose, one thing after the other: it goes into a folder, is fine as it is, waits, or goes into the trash. */
export function SortingDialog({ assets, readOnly = false, onMutated, onClose }: { assets: readonly AssetDTO[]; readOnly?: boolean; onMutated: () => void; onClose: () => void }) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const sorting = useSorting(assets, { readOnly, onMutated })
  const { current, locked, left, total, count } = sorting
  const { options, empty, placeholder, label } = useFolderOptions(true, current ? [current] : [])
  const { create } = useFolderActions()
  const box = useRef<HTMLDivElement>(null)
  const addTag = useRef<HTMLButtonElement>(null)
  const [tagging, setTagging] = useState(false)
  const rest = () => box.current?.focus({ preventScroll: true })

  // The keyboard belongs to the pile from the first moment on, and not to the first button.
  useLayoutEffect(() => { box.current?.focus({ preventScroll: true }) }, [])
  // Bound anew with every thing in the same frame, so that a fast second key already means the next one.
  useLayoutEffect(() => {
    const act = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase()
      const mod = e.metaKey || e.ctrlKey
      if (tagging && key !== 'escape') return
      const field = isEditableTarget(e.target)
      const does = key === 'escape' ? (tagging ? () => { setTagging(false); rest() } : field ? rest : onClose)
        : field ? undefined
        : mod ? (key === 'z' && !e.shiftKey ? sorting.undo : undefined)
        : e.altKey || !current ? undefined
        : key === ' ' || key === 'arrowright' ? sorting.keep
        : key >= '0' && key <= '5' && key.length === 1 ? () => sorting.rate(Number(key))
        : key === 'f' ? () => box.current?.querySelector('input')?.focus()
        : key === 't' ? () => setTagging(true)
        : key === 's' ? sorting.skip
        : key === 'backspace' || key === 'delete' ? sorting.trash : undefined
      if (!does) return
      e.preventDefault()
      e.stopPropagation()
      void does()
    }
    window.addEventListener('keydown', act, true)
    return () => window.removeEventListener('keydown', act, true)
  })

  const became = ([['filed', zh ? '放进文件夹' : 'filed'], ['kept', zh ? '不用归类' : 'fine as they are'], ['skipped', zh ? '跳过' : 'skipped'], ['trashed', zh ? '扔进回收站' : 'in the trash']] as const)
    .filter(([fate]) => count(fate)).map(([fate, word]) => (zh ? `${word} ${count(fate)}` : `${count(fate)} ${word}`)).join(' · ')
  const undo = <Button size="sm" variant="ghost" data-testid="sorting-undo" disabled={locked || !sorting.canUndo} onClick={() => void sorting.undo()}><Undo2 size={15} />{zh ? '上一个' : 'Back'}<kbd>⌘Z</kbd></Button>
  return (
    <Modal open onClose={onClose} widthClass="max-w-[940px]" title={zh ? '一个一个整理' : 'Sort them one by one'} subtitle={current ? <span data-testid="sorting-left">{zh ? `第 ${total - left + 1} 个，共 ${total} 个` : `${total - left + 1} of ${total}`}</span> : undefined}>
      <div ref={box} tabIndex={-1} data-testid="sorting-dialog" className="weft-sorting weft-no-ring">
        {current ? (
          <>
            <Thing asset={current} leaving={sorting.leaving} />
            <div className="weft-sorting-side">
              <h3>{current.title || current.id}</h3>
              <p>{labelFacts(current, zh)}</p>
              <Stars value={current.rating} readOnly={readOnly || locked} onRate={(rating) => void sorting.rate(rating)} />
              <div className="weft-words" data-testid="sorting-tags">
                {[...taggedBy([current]).keys()].map((tag) => <button key={tag} type="button" disabled={readOnly || locked} title={zh ? `去掉 ${tag}` : `Remove ${tag}`} onClick={() => void sorting.tag([], [tag])}>{tag}</button>)}
                {!readOnly && <button ref={addTag} type="button" className="weft-sorting-tag" aria-expanded={tagging} onClick={() => setTagging(true)}><Plus size={13} strokeWidth={2} aria-hidden="true" />{zh ? '标签' : 'Tag'}<kbd>T</kbd></button>}
              </div>
              <TagPicker open={tagging} assets={[current]} anchorRef={addTag} onClose={() => { setTagging(false); rest() }} tagging={{ add: (tags) => sorting.tag(tags), drop: (tag) => sorting.tag([], [tag]) }} />
              {!readOnly && (
                <div className="weft-sorting-folders" data-testid="sorting-folders">
                  <PickList key={current.id} quiet options={options} placeholder={placeholder} label={label} empty={empty} onClose={rest} onPick={(folder) => void sorting.file(folder.id)} onCreate={(name) => void create(name).then((made) => made && sorting.file(made.id))} />
                </div>
              )}
            </div>
            <footer>
              <Button size="sm" variant="primary" data-testid="sorting-keep" disabled={locked || readOnly} onClick={() => void sorting.keep()}><Check size={15} />{zh ? '不用归类' : 'Fine as it is'}<kbd>{zh ? '空格' : 'Space'}</kbd></Button>
              <Button size="sm" variant="ghost" data-testid="sorting-skip" disabled={locked} onClick={sorting.skip}><SkipForward size={15} />{zh ? '跳过' : 'Skip'}<kbd>S</kbd></Button>
              <Button size="sm" variant="ghost" data-testid="sorting-trash" disabled={locked || readOnly} onClick={() => void sorting.trash()}><Trash2 size={15} />{zh ? '扔掉' : 'Trash'}<kbd>⌫</kbd></Button>
              <span className="flex-1" />
              {undo}
            </footer>
          </>
        ) : sorting.waiting ? <p role="status" className="weft-sorting-end">{t('common.loading')}</p> : (
          <div className="weft-sorting-end" data-testid="sorting-end">
            <h3>{zh ? '都整理好了' : 'Everything is sorted'}</h3>
            {became && <p data-testid="sorting-became">{became}</p>}
            <div><Button size="md" variant="primary" onClick={onClose}>{zh ? '完成' : 'Done'}</Button>{sorting.canUndo && undo}</div>
          </div>
        )}
      </div>
    </Modal>
  )
}
