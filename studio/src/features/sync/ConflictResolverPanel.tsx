import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, ChevronRight } from 'lucide-react'
import { conflictsQuery } from '../../api/endpoints/sync'
import { useI18n } from '../../i18n'
import { ConflictDiffModal, diffLabel } from './ConflictDiffModal'
import { Card, metaClass, QueryMessage } from './syncControls'

export function ConflictResolverPanel({ readOnly }: { readOnly: boolean }) {
  const { t } = useI18n()
  const query = useQuery(conflictsQuery())
  const [id, setId] = useState<string | null>(null)
  if (!query.data) return <QueryMessage error={query.error} />
  const conflicts = query.data.conflicts ?? []
  const selected = conflicts.find(c => c.id === id)
  return <>
    <Card title={t('sync.conflictCount', { count: query.data.open_count })}>
      {query.data.open_count === 0 && <div className="flex items-center gap-2 py-2 text-sm">
        <CheckCircle2 size={18} className="text-[var(--ok)]" />{t('sync.noConflicts')}
      </div>}
      {conflicts.map(c => <button key={c.id} type="button" aria-expanded={c.id === id} onClick={() => setId(c.id)}
        className="flex w-full items-center gap-3 rounded-[var(--radius-control-sm)] p-2 text-left hover:bg-[var(--bg-hover)]">
        <span className="min-w-0 flex-1"><strong className="block truncate text-sm">{c.entity_title || c.entity_id}</strong>
          <span className={metaClass}>{c.field_names.map(field => diffLabel(field, t)).join(' · ')}</span></span><ChevronRight size={15} />
      </button>)}
    </Card>
    {selected && <ConflictDiffModal key={selected.id} conflict={selected} readOnly={readOnly} onClose={() => setId(null)} />}
  </>
}
