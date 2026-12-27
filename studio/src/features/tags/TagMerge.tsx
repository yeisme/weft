import { useState } from 'react'
import type { TagWithPreviewDTO } from '../../api/endpoints/tags'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { PickList } from '../../components/ui/Picker'
import { useI18n } from '../../i18n'
import { isOwnTag } from '../vault/place/tagWords'
import { TagSign } from './TagFace'

/** Two tags become one. Nothing happens before the sentence about it has been read. */
export function TagMerge({ source, target: known, tags, onMerge, onClose }: {
  source: string
  /** Left out where it is still to be chosen. */
  target?: string
  tags: readonly TagWithPreviewDTO[]
  onMerge: (source: string, target: string) => Promise<void>
  onClose: () => void
}) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const [target, setTarget] = useState(known)
  const [busy, setBusy] = useState(false)
  const count = tags.find((tag) => tag.key === source)?.count ?? 0
  const merge = async () => {
    if (!target || busy) return
    setBusy(true)
    await onMerge(source, target)
    onClose()
  }
  const title = target ? (zh ? '合并标签' : 'Merge tags') : zh ? `把「${source}」合并到` : `Merge “${source}” into`
  return (
    <Modal open onClose={() => { if (!busy) onClose() }} title={title} widthClass="max-w-md">
      {!target ? (
        <div data-testid="tag-merge-choose">
          <PickList stay label={title} placeholder={zh ? '找标签' : 'Find a tag'} empty={zh ? '没有别的标签' : 'There is no other tag'} onClose={onClose} onPick={(option) => setTarget(option.id)}
            options={tags.filter((tag) => tag.key !== source && isOwnTag(tag.key)).map((tag) => ({ id: tag.key, label: tag.key, icon: <TagSign color={tag.color} />, hint: tag.count }))} />
        </div>
      ) : (
        <div data-testid="tag-merge-confirm">
          <p className="weft-tidy-words" aria-hidden="true"><s>{source}</s><span>→</span><b>{target}</b></p>
          <p className="mt-2 text-[13px] leading-5 text-pretty text-[var(--ink-2)]">
            {zh ? `${count} 个素材上的「${source}」会换成「${target}」，「${source}」就没有了。之后可以撤销。` : `“${source}” becomes “${target}” on ${count} ${count === 1 ? 'asset' : 'assets'}, and is gone afterwards. It can be undone.`}
          </p>
          <div className="mt-4 flex justify-end gap-2">
            <Button data-testid="tag-merge-cancel" disabled={busy} onClick={onClose}>{t('common.cancel')}</Button>
            <Button variant="primary" autoFocus data-testid="tag-merge-confirm-btn" loading={busy} onClick={() => void merge()}>{t('tags.merge')}</Button>
          </div>
        </div>
      )}
    </Modal>
  )
}
