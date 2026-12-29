import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Trash2 } from 'lucide-react'
import {
  createGlossaryTerm,
  deleteGlossaryTerm,
  listGlossary,
  translationQueryKeys,
  type TranslationLocale,
} from '../../api/endpoints/translate'
import { Say } from '../page/Part'
import { Button } from '../ui/Button'
import { CustomSelect } from '../ui/CustomSelect'
import { Modal } from '../ui/Modal'
import { useCraftT } from '../../i18n/craftCopy'
import { useCraftT as useM18CraftT } from '../../i18n/m18CraftCopy'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'

interface GlossaryModalProps {
  open: boolean
  readOnly?: boolean
  onClose: () => void
}

export function GlossaryModal({ open, readOnly = false, onClose }: GlossaryModalProps) {
  const { ct } = useCraftT()
  const m18t = useM18CraftT()
  const { t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)

  const [sourceTerm, setSourceTerm] = useState('')
  const [targetLocale, setTargetLocale] = useState<TranslationLocale>('en')
  const [targetTerm, setTargetTerm] = useState('')
  const [saving, setSaving] = useState(false)

  const glossaryQuery = useQuery({
    queryKey: translationQueryKeys.glossary,
    queryFn: ({ signal }) => listGlossary(signal),
    enabled: open,
    retry: false,
  })

  const terms = glossaryQuery.data?.items ?? []

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault()
    if (readOnly || saving || !sourceTerm.trim() || !targetTerm.trim()) return
    setSaving(true)
    try {
      await createGlossaryTerm({
        source_term: sourceTerm.trim(),
        target_locale: targetLocale,
        target_term: targetTerm.trim(),
        locked: true,
      })
      setSourceTerm('')
      setTargetTerm('')
      void qc.invalidateQueries({ queryKey: translationQueryKeys.glossary })
      pushToast({ tone: 'success', title: ct('glossary.addedToast') })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id: string) => {
    if (readOnly) return
    try {
      await deleteGlossaryTerm(id)
      void qc.invalidateQueries({ queryKey: translationQueryKeys.glossary })
      pushToast({ tone: 'success', title: ct('glossary.deletedToast') })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={ct('glossary.title')}
      subtitle={ct('glossary.subtitle')}
      widthClass="max-w-lg"
    >
      <div data-testid="glossary-modal" className="text-[13px] leading-5">
        {!readOnly && (
          <form onSubmit={(e) => void handleAdd(e)} className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_104px_1fr_auto]">
            <input value={sourceTerm} onChange={(e) => setSourceTerm(e.target.value)} placeholder={ct('glossary.sourcePlaceholder')} aria-label={ct('glossary.sourceTerm')} className="weft-field h-8 min-w-0 rounded-[var(--radius-control)] px-2.5" />
            <CustomSelect
              value={targetLocale}
              onChange={(v) => setTargetLocale(v as TranslationLocale)}
              variant="compact"
              ariaLabel={ct('glossary.targetLocale')}
              options={[
                { value: 'en', label: 'English' },
                { value: 'zh-CN', label: '中文' },
              ]}
            />
            <input value={targetTerm} onChange={(e) => setTargetTerm(e.target.value)} placeholder={ct('glossary.targetPlaceholder')} aria-label={ct('glossary.targetTerm')} className="weft-field h-8 min-w-0 rounded-[var(--radius-control)] px-2.5" />
            <Button type="submit" variant="primary" disabled={saving || !sourceTerm.trim() || !targetTerm.trim()}>{ct('glossary.addTerm')}</Button>
          </form>
        )}

        {glossaryQuery.isError ? (
          <div data-testid="glossary-query-error" role="alert">
            <Say tone="bad" icon={<AlertTriangle size={15} />}>
              {m18t('errorBody')}
              <Button size="xs" variant="secondary" onClick={() => void glossaryQuery.refetch()}>{m18t('retry')}</Button>
            </Say>
          </div>
        ) : terms.length === 0 ? <p className="py-4 text-[var(--ink-3)]">{ct('glossary.empty')}</p> : (
          <div className="max-h-72 divide-y divide-[var(--line)] overflow-y-auto border-y border-[var(--line)]">
            {terms.map((term) => (
              <div key={term.id} data-testid={`glossary-term-${term.id}`} className="group flex min-h-10 items-center gap-3">
                <span className="min-w-0 flex-1 truncate font-medium text-[var(--ink)]">{term.source_term}</span>
                <span className="min-w-0 flex-1 truncate text-[var(--ink)]">{term.target_term}</span>
                <span className="shrink-0 text-[12px] text-[var(--ink-3)]">{term.target_locale === 'zh-CN' ? '中文' : 'English'}</span>
                {!readOnly && (
                  <button type="button" data-size="sm" aria-label={ct('glossary.deleteTerm', { term: term.source_term })} title={ct('glossary.deleteTerm', { term: term.source_term })} onClick={() => void handleDelete(term.id)} className="weft-icon-btn hover:!text-[var(--danger)]"><Trash2 size={13} /></button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  )
}
