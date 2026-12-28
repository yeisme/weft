import { useState, type FormEvent } from 'react'
import type { TagWithPreviewDTO } from '../../api/endpoints/tags'
import type { TagGroupDTO } from '../../api/types.gen'
import { Say } from '../../components/page/Part'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Field, Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { DEFAULT_SWATCH_HEX } from '../../design/swatches'
import { useI18n } from '../../i18n'
import { tagWord } from './tagLook'
import { TagPalettePicker } from './TagPalettePicker'

export interface TagDraft {
  name: string
  color: string
  group_id: string
}

function Foot({ busy, disabled, yes, onClose }: { busy: boolean; disabled: boolean; yes: string; onClose: () => void }) {
  const { t } = useI18n()
  return (
    <div className="flex justify-end gap-2">
      <Button onClick={onClose}>{t('common.cancel')}</Button>
      <Button type="submit" variant="primary" loading={busy} disabled={disabled}>{yes}</Button>
    </div>
  )
}

/** What a tag is called, its colour, and the group it stands in. A name that is taken already means the two become one. */
export function TagForm({ tag, taken, groups, onSave, onMerge, onClose }: {
  tag: TagWithPreviewDTO
  taken: readonly string[]
  groups: readonly TagGroupDTO[]
  onSave: (draft: TagDraft) => Promise<void>
  onMerge: (target: string) => void
  onClose: () => void
}) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const [name, setName] = useState(tag.key)
  const [color, setColor] = useState(tag.color ?? '')
  const [group, setGroup] = useState(tag.group_id ?? '')
  const [busy, setBusy] = useState(false)
  const word = tagWord(name).toLowerCase()
  const other = word !== tag.key.toLowerCase() ? taken.find((key) => key.toLowerCase() === word) : undefined
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!word || busy) return
    if (other) return onMerge(other)
    setBusy(true)
    await onSave({ name: word, color, group_id: group })
    onClose()
  }
  return (
    <Modal open onClose={onClose} title={zh ? `标签「${tag.key}」` : `Tag “${tag.key}”`} widthClass="max-w-md">
      <form data-testid="tag-form" onSubmit={(e) => void submit(e)} className="grid gap-4">
        <Field label={zh ? '名称' : 'Name'}><Input autoFocus required data-testid="tag-form-name" value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.currentTarget.select()} /></Field>
        {other && <Say tone="warn" testId="tag-form-taken" role="status">{zh ? `已经有「${other}」了，保存会把这两个合并成一个。` : `“${other}” exists already. Saving merges the two into one.`}</Say>}
        <Field label={zh ? '颜色' : 'Colour'}><TagPalettePicker value={color} testIdPrefix="tag-form-color" onChange={setColor} /></Field>
        {groups.length > 0 && (
          <Field label={zh ? '分组' : 'Group'}>
            <CustomSelect value={group} onChange={setGroup} dataTestId="tag-form-group" ariaLabel={zh ? '分组' : 'Group'}
              options={[{ value: '', label: zh ? '没有分组' : 'No group' }, ...groups.map((item) => ({ value: item.id, label: item.name, dotColor: item.color }))]} />
          </Field>
        )}
        <Foot busy={busy} disabled={!word} yes={other ? (zh ? '合并…' : 'Merge…') : t('common.save')} onClose={onClose} />
      </form>
    </Modal>
  )
}

/** A group is a name and a colour. Its tags are put in afterwards. */
export function GroupForm({ onCreate, onClose }: { onCreate: (name: string, color: string) => Promise<void>; onClose: () => void }) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const [name, setName] = useState('')
  const [color, setColor] = useState<string>(DEFAULT_SWATCH_HEX)
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim() || busy) return
    setBusy(true)
    await onCreate(name.trim(), color)
    onClose()
  }
  return (
    <Modal open onClose={onClose} title={t('tags.newGroup')} widthClass="max-w-md">
      <form data-testid="tag-group-form" onSubmit={(e) => void submit(e)} className="grid gap-4">
        <Field label={zh ? '名称' : 'Name'}><Input autoFocus required data-testid="tag-group-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={zh ? '例如：风格、媒介、客户' : 'Such as: style, medium, client'} /></Field>
        <Field label={zh ? '颜色' : 'Colour'}><TagPalettePicker value={color} testIdPrefix="tag-group-color" none={false} onChange={setColor} /></Field>
        <Foot busy={busy} disabled={!name.trim()} yes={t('common.create')} onClose={onClose} />
      </form>
    </Modal>
  )
}
