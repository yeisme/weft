import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { resolveConflict, type Resolution, type SyncConflictDTO } from '../../api/endpoints/sync'
import { Button } from '../../components/ui/Button'
import { useI18n, type TranslatorFn, type TranslationKey } from '../../i18n'
import { cardClass, inputClass, metaClass, useSyncAction } from './syncControls'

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
  return <div>
    <h4 className="border-y border-[var(--line)] bg-[var(--bg-well)] px-2 py-1 text-xs font-medium">{diffLabel(field, t)}</h4>
    {Array.from({ length: rows }, (_, i) => {
      const left = cell(local, i)
      const right = cell(remote, i)
      const changed = left !== right
      return <div key={i} className="grid grid-cols-2 divide-x divide-[var(--line)] font-mono text-xs">
        <div className={`min-w-0 whitespace-pre-wrap break-words px-2 py-0.5 ${changed && left !== undefined ? 'bg-[var(--danger-bg)]' : ''}`}>{left ?? '—'}</div>
        <div className={`min-w-0 whitespace-pre-wrap break-words px-2 py-0.5 ${changed && right !== undefined ? 'bg-[var(--ok-bg)]' : ''}`}>{right ?? '—'}</div>
      </div>
    })}
  </div>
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
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [])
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
  return <section aria-label={t('sync.compare')} className={cardClass}>
    <div className="flex items-start justify-between gap-2">
      <div>
        <h2 ref={heading} tabIndex={-1} className="text-sm font-semibold">{title}</h2>
        <p className={metaClass}>{diffLabel(conflict.entity_kind, t)}</p>
      </div>
      <Button variant="ghost" aria-label={t('common.close')} onClick={onClose} disabled={action.isPending}><X size={14} /></Button>
    </div>
    <div className="flex flex-wrap gap-1">{conflict.field_names.map(field => <span key={field}
      className="rounded-full bg-[var(--star-bg)] px-2 py-0.5 text-xs text-[var(--star)]">{diffLabel(field, t)}</span>)}</div>
    <div className="overflow-hidden rounded-[8px] border border-[var(--line)]">
      <div className="grid grid-cols-2 divide-x divide-[var(--line)]">
        <div className="p-2"><h3 className="text-xs font-semibold">{t('sync.localVersion')}</h3><p className="break-all text-xs">{conflict.local_hlc}</p>{conflict.local_snapshot === null && <p className={metaClass}>{t('sync.deleted')}</p>}</div>
        <div className="p-2"><h3 className="text-xs font-semibold">{t('sync.remoteVersion')}</h3><p className="break-all text-xs">{conflict.remote_device_name || conflict.remote_device_id} · {conflict.remote_hlc}</p>{conflict.remote_snapshot === null && <p className={metaClass}>{t('sync.deleted')}</p>}</div>
      </div>
      {primaryFields.map(field => <FieldDiff key={field} field={field} conflict={conflict} />)}
    </div>
    {unchangedFields.length > 0 && changedFields.length > 0 && (
      <details className="rounded-[8px] border border-[var(--line)] bg-[var(--bg-canvas)]">
        <summary className="cursor-pointer select-none px-2.5 py-1.5 text-xs text-[var(--ink-2)] hover:text-[var(--ink)]">
          {t('sync.unchangedFields', { count: unchangedFields.length })}
        </summary>
        <div className="border-t border-[var(--line)]">
          {unchangedFields.map(field => <FieldDiff key={field} field={field} conflict={conflict} />)}
        </div>
      </details>
    )}
    {editing && <label className="grid gap-1 text-xs">{t('sync.mergedFields')}
      <textarea rows={7} className={inputClass + ' font-mono'} value={draft} aria-invalid={invalid}
        onChange={e => { setDraft(e.target.value); setInvalid(false) }} />
      {invalid && <span role="alert" className="text-[var(--danger)]">{t('sync.invalidFields')}</span>}
    </label>}
    <div className="flex flex-wrap gap-2">
      {(['keep_local', 'keep_remote', 'keep_both', 'manual_merge'] as const).map(strategy =>
        <Button key={strategy} disabled={readOnly || action.isPending}
          variant={editing && strategy === 'manual_merge' ? 'primary' : 'secondary'}
          onClick={() => submit(strategy)}>{t(`sync.${strategy}`)}</Button>)}
    </div>
  </section>
}
