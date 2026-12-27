import { useDeferredValue, useState, type FormEvent } from 'react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { createCollection, listAssets, patchCollection } from '../../api/endpoints/vault'
import { formatActionError } from '../../api/errorMessage'
import { Say } from '../../components/page/Part'
import { Button } from '../../components/ui/Button'
import { Field, Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { DEFAULT_SWATCH_HEX } from '../../design/swatches'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore, type SmartFolderModalState } from '../../state/ui'
import { TagPalettePicker } from '../tags/TagPalettePicker'
import { pictureUrl } from './media/mediaKind'
import { KindMark } from './objects/KindMark'
import { Fold } from './place/Fold'
import { SmartFolderRuleBuilder } from './SmartFolderRuleBuilder'
import './smartFolder.css'

/** What the conditions find right now, so that nobody has to imagine it. */
function Found({ query }: { query: string }) {
  const zh = useI18n().locale === 'zh-CN'
  const q = useDeferredValue(query.trim())
  const found = useQuery({
    queryKey: [...queryKeys.vaultAssetsAll, 'rules', q], queryFn: ({ signal }) => listAssets({ q, limit: 8 }, signal),
    enabled: Boolean(q), staleTime: 10_000, retry: false, placeholderData: keepPreviousData,
  })
  if (!q) return <p className="weft-rules-found">{zh ? '选一个条件，符合的素材会自己进来。' : 'Choose a condition. Whatever matches comes in by itself.'}</p>
  if (found.isError) return <Say tone="warn">{zh ? '这样写查不到，看看条件是不是写对了。' : 'That cannot be looked up. Check how the conditions are written.'}</Say>
  if (!found.data) return <p className="weft-rules-found" role="status">{zh ? '正在找…' : 'Looking…'}</p>
  const { items, total } = found.data
  return (
    <p className="weft-rules-found" role="status" data-testid="smart-folder-found">
      <span>{zh ? `现在有 ${total.toLocaleString()} 个符合` : `${total.toLocaleString()} match right now`}</span>
      <i aria-hidden="true">{items.map((asset) => { const src = pictureUrl(asset); return src ? <img key={asset.id} src={src} alt="" /> : <b key={asset.id}><KindMark asset={asset} size={15} /></b> })}</i>
    </p>
  )
}

function SmartFolderForm({ modal, close }: { modal: SmartFolderModalState; close: () => void }) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const [name, setName] = useState(modal.initialName ?? '')
  const [query, setQuery] = useState(modal.initialQuery ?? '')
  const [color, setColor] = useState<string>(modal.initialColor || DEFAULT_SWATCH_HEX)
  const [saving, setSaving] = useState(false)
  const ready = Boolean(name.trim() && query.trim())

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (!ready || saving) return
    setSaving(true)
    const folder = { name: name.trim(), query_expr: query.trim(), color }
    try {
      await (modal.editingId ? patchCollection(modal.editingId, folder) : createCollection({ ...folder, kind: 'smart' }))
      for (const queryKey of [queryKeys.vaultCollectionsAll, queryKeys.vaultFacets]) void qc.invalidateQueries({ queryKey })
      close()
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
      setSaving(false)
    }
  }
  return (
    <Modal open onClose={close} title={t(modal.editingId ? 'folder.editSmartTitle' : 'folder.createSmartTitle')} widthClass="max-w-[620px]">
      <form onSubmit={(e) => void save(e)} data-testid="smart-folder-form" className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <div className="weft-rules-head">
          <Field label={t('folder.nameLabel')}><Input autoFocus required value={name} onChange={(e) => setName(e.target.value)} placeholder={t('folder.namePlaceholder')} /></Field>
          <Field label={t('folder.colorLabel')} as="div"><TagPalettePicker value={color} none={false} testIdPrefix="smart-folder-color" onChange={setColor} /></Field>
        </div>
        <div className="weft-rules">
          <SmartFolderRuleBuilder queryExpr={query} onChangeQuery={setQuery} />
          <Fold id="rules-written" title={t('folder.queryLabel')} open={false}>
            <Input mono value={query} aria-label={t('folder.queryLabel')} data-testid="smart-folder-query" onChange={(e) => setQuery(e.target.value)} placeholder={t('folder.queryPlaceholder')} spellCheck={false} />
          </Fold>
        </div>
        <Found query={query} />
        <div className="flex justify-end gap-2">
          <Button onClick={close}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" loading={saving} disabled={!ready}>{t('common.save')}</Button>
        </div>
      </form>
    </Modal>
  )
}

/** A folder that fills itself: a name, and what has to be true of the things in it. */
export function SmartFolderModal() {
  const modal = useUIStore((s) => s.smartFolderModal)
  const close = useUIStore((s) => s.closeSmartFolderModal)
  return modal.open ? <SmartFolderForm key={modal.editingId ?? modal.initialQuery ?? ''} modal={modal} close={close} /> : null
}
