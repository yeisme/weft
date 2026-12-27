import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight } from 'lucide-react'
import { conflictsQuery } from '../../api/endpoints/sync'
import { ConflictsIcon } from '../../components/icons/settings'
import { Part } from '../../components/page/Part'
import { EmptyState } from '../../components/ui/EmptyState'
import { useI18n } from '../../i18n'
import { ConflictDiffModal, diffLabel } from './ConflictDiffModal'
import { QueryMessage } from './syncControls'

/** What was changed on two devices. One that is pressed opens below its line. */
export function ConflictResolverPanel({ readOnly }: { readOnly: boolean }) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const query = useQuery(conflictsQuery())
  const [id, setId] = useState<string | null>(null)
  if (!query.data) return <QueryMessage error={query.error} />
  const conflicts = query.data.conflicts ?? []
  if (!query.data.open_count) return <EmptyState variant="region" icon={<ConflictsIcon size={30} />} title={t('sync.noConflicts')} body={zh ? '两台设备改了同一处时，会在这里让你选。' : 'When two devices change the same thing, you choose here.'} />
  return (
    <Part name={zh ? '等你决定' : 'For you to decide'} count={query.data.open_count}>
      {conflicts.map((c) => (
        <div key={c.id}>
          <div className="weft-line" data-tall="" data-current={c.id === id || undefined}>
            <div className="weft-line-words">
              <button type="button" className="weft-line-reach" aria-expanded={c.id === id} onClick={() => setId(c.id === id ? null : c.id)}>{c.entity_title || c.entity_id}</button>
              <small>{[diffLabel(c.entity_kind, t), ...c.field_names.map((field) => diffLabel(field, t))].join(' · ')}</small>
            </div>
            <ChevronRight size={15} aria-hidden="true" className={`flex-none text-[var(--ink-3)] ${c.id === id ? 'rotate-90' : ''}`} />
          </div>
          {c.id === id && <ConflictDiffModal conflict={c} readOnly={readOnly} onClose={() => setId(null)} />}
        </div>
      ))}
    </Part>
  )
}
