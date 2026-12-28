import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { resolveConflict, type Resolution, type SyncConflictDTO } from '../../api/endpoints/sync'
import { Button } from '../../components/ui/Button'
import { Disclosure } from '../../components/ui/Disclosure'
import { Field, Textarea } from '../../components/ui/Input'
import { useI18n, type TranslatorFn, type TranslationKey } from '../../i18n'
import { useSyncAction } from './syncControls'

const labels: Record<string, TranslationKey | undefined> = {
  asset: 'sync.asset', task: 'sync.task', project: 'sync.project', topic: 'sync.topic', canvas_node: 'sync.canvasNode',
  title: 'sync.fieldTitle', note: 'sync.note', name: 'sync.name', '$deleted': 'sync.deletion',
}

export function diffLabel(value: string, t: TranslatorFn) {
  const key = labels[value]
  return key ? t(key) : value.replaceAll('_', ' ')
}

function lines(snapshot: Record<string, unknown>, field: string): string[] {
  if (!Object.hasOwn(snapshot, field)) return []
  const value = snapshot[field]
  return (typeof value === 'string' ? value : JSON.stringify(value, null, 2)).split('\n')
}

function FieldDiff({ field, conflict }: { field: string; conflict: SyncConflictDTO }) {
  const { t } = useI18n()
  const local = lines(conflict.local_snapshot ?? {}, field)
  const remote = lines(conflict.remote_snapshot ?? {}, field)
  // Align common beginnings and endings, even when a field gained or lost lines.
  let start = 0
  let end = 0
  const shorter = Math.min(local.length, remote.length)
  while (start < shorter && local[start] === remote[start]) start++
  while (end < shorter - start && local[local.length - 1 - end] === remote[remote.length - 1 - end]) end++
  const rows = Math.max(local.length, remote.length)
  const cell = (side: string[], line: number) => line < rows - end
    ? (line < side.length - end ? side[line] : undefined)
    : side[line - rows + side.length]
  return (
    <div className="weft-versions-field">
      <h4>{diffLabel(field, t)}</h4>
      {Array.from({ length: rows }, (_, i) => {
        const left = cell(local, i)
        const right = cell(remote, i)
        const changed = left !== right
        return (
          <div key={i} className="weft-versions-row">
            <div data-changed={(changed && left !== undefined) || undefined}>{left ?? '—'}</div>
            <div data-changed={(changed && right !== undefined) || undefined}>{right ?? '—'}</div>
          </div>
        )
      })}
    </div>
  )
}

export function ConflictDiffModal({ conflict, readOnly, onClose }: {
  conflict: SyncConflictDTO; readOnly: boolean; onClose: () => void
}) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const action = useSyncAction()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(() => {
    const snapshot = conflict.local_snapshot ?? conflict.remote_snapshot ?? {}
    const fields = conflict.field_names.includes('$deleted') ? snapshot :
      Object.fromEntries(Object.entries(snapshot).filter(([key]) => conflict.field_names.includes(key)))
    return JSON.stringify(fields, null, 2)
  })
  const [invalid, setInvalid] = useState(false)
  const title = conflict.entity_title || conflict.entity_id
  const submit = (strategy: Resolution) => {
    let merged: Record<string, unknown> | undefined
    if (strategy === 'manual_merge') {
      if (!editing) { setEditing(true); return }
      try {
        const parsed: unknown = JSON.parse(draft)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error()
        merged = parsed as Record<string, unknown>
      } catch {
        setInvalid(true)
        return
      }
    }
    action.mutate(async () => {
      await resolveConflict(conflict.id, strategy, merged)
      onClose()
      await qc.invalidateQueries()
      return t('sync.resolved', { title })
    })
  }
  const allFields = [...new Set([...conflict.field_names, ...Object.keys(conflict.local_snapshot ?? {}), ...Object.keys(conflict.remote_snapshot ?? {})])].filter(field => field !== '$deleted')
  const isDiffField = (field: string) => {
    if (conflict.field_names.includes(field)) return true
    const l = JSON.stringify((conflict.local_snapshot ?? {})[field])
    const r = JSON.stringify((conflict.remote_snapshot ?? {})[field])
    return l !== r
  }
  const changedFields = allFields.filter(isDiffField)
  const unchangedFields = allFields.filter(field => !isDiffField(field))
  const primaryFields = changedFields.length > 0 ? changedFields : allFields
  const device = conflict.remote_device_name || conflict.remote_device_id
  return (
    <section aria-label={t('sync.compare')} className="weft-versions">
      <header className="weft-versions-row">
        <div><h3>{t('sync.localVersion')}</h3><p>{conflict.local_snapshot === null ? t('sync.deleted') : conflict.local_hlc}</p></div>
        <div><h3>{t('sync.remoteVersion')}</h3><p>{device} · {conflict.remote_snapshot === null ? t('sync.deleted') : conflict.remote_hlc}</p></div>
      </header>
      {primaryFields.map((field) => <FieldDiff key={field} field={field} conflict={conflict} />)}
      {unchangedFields.length > 0 && changedFields.length > 0 && (
        <Disclosure variant="line" label={t('sync.unchangedFields', { count: unchangedFields.length })}>
          {unchangedFields.map((field) => <FieldDiff key={field} field={field} conflict={conflict} />)}
        </Disclosure>
      )}
      {editing && (
        <Field label={t('sync.mergedFields')} error={invalid ? t('sync.invalidFields') : undefined}>
          <Textarea rows={7} mono autoFocus invalid={invalid} value={draft} onChange={(e) => { setDraft(e.target.value); setInvalid(false) }} />
        </Field>
      )}
      <div className="flex flex-wrap gap-2">
        {(['keep_local', 'keep_remote', 'keep_both', 'manual_merge'] as const).map((strategy) => (
          <Button key={strategy} disabled={readOnly || action.isPending} variant={editing && strategy === 'manual_merge' ? 'primary' : 'secondary'} onClick={() => submit(strategy)}>{t(`sync.${strategy}`)}</Button>
        ))}
      </div>
    </section>
  )
}
