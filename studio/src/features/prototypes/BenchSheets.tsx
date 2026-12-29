import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { prototypeQueryKeys, updatePrototype, type PrototypeDTO, type PrototypeScreenDTO } from '../../api/endpoints/prototypes'
import { formatActionError } from '../../api/errorMessage'
import { Question } from '../../components/page/Question'
import { FormSheet } from '../../components/ui/FormSheet'
import { Field, Input } from '../../components/ui/Input'
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'
import { useUIStore } from '../../state/ui'
import { screenName, useBenchSheets } from './screens'
import type { useScreenActions } from './useScreenActions'

interface Props {
  prototype: PrototypeDTO
  device: string
  actions: ReturnType<typeof useScreenActions>
}

/** The names and the question that belong to the bench. The side bar opens them as well. */
export function BenchSheets({ prototype, device, actions }: Props) {
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const { naming, deleting } = useBenchSheets()
  const versions = deleting ? (prototype.screens ?? []).filter((s) => s.parent_screen_id === deleting.id).length : 0
  return (
    <>
      {naming && <NameSheet key={typeof naming === 'string' ? naming : naming.id} what={naming} prototype={prototype} device={device} actions={actions} />}
      {deleting && (
        <Question testId="proto-screen-delete" title={zh ? `删除「${screenName(deleting, zh)}」？` : `Delete “${screenName(deleting, zh)}”?`} yes={zh ? '删除' : 'Delete'}
          body={zh ? `它的版本和批注会一起删掉，不能恢复。${versions ? '由它做出来的几版会留下。' : ''}` : `Its history and its notes go with it, for good.${versions ? ' The versions made of it stay.' : ''}`}
          onNo={() => useBenchSheets.setState({ deleting: null })} onYes={() => { actions.remove.mutate(deleting); useBenchSheets.setState({ deleting: null }) }} />
      )}
    </>
  )
}

function NameSheet({ what, prototype, device, actions }: Props & { what: 'new' | 'prototype' | PrototypeScreenDTO }) {
  const t = useProtoPlaybookT()
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const qc = useQueryClient()
  const was = what === 'new' ? '' : what === 'prototype' ? prototype.title : what.title
  const [name, setName] = useState(was)
  const rename = useMutation({
    mutationFn: (title: string) => updatePrototype(prototype.id, { title }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: prototypeQueryKeys.prototype(prototype.id) }); void qc.invalidateQueries({ queryKey: ['prototypes'] }) },
    onError: (err) => useUIStore.getState().pushToast({ tone: 'error', ...formatActionError(err, zh ? '没有改成，请再试一次。' : 'That did not work. Try again.') }),
  })
  const title = name.trim()
  const save = async () => {
    if (what === 'new') await actions.add.mutateAsync({ title, device })
    else if (title === was) return
    else if (what === 'prototype') await rename.mutateAsync(title)
    else await actions.rename.mutateAsync({ id: what.id, title })
  }
  return (
    <FormSheet testId="proto-name" title={what === 'new' ? t('proto.addScreen') : zh ? '改名' : 'Rename'} yes={what === 'new' ? (zh ? '新建' : 'Add') : zh ? '保存' : 'Save'} ready={Boolean(title)} widthClass="max-w-sm"
      onClose={() => useBenchSheets.setState({ naming: null })} onSubmit={save}>
      <Field label={t('proto.fieldTitle')}>
        <Input autoFocus size="lg" data-testid="proto-name-input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder={what === 'new' ? (zh ? '比如：预约' : 'For example: Booking') : undefined} />
      </Field>
    </FormSheet>
  )
}
