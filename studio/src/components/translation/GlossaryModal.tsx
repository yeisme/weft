import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Lock, Plus, Trash2 } from 'lucide-react'
import {
  createGlossaryTerm,
  deleteGlossaryTerm,
  listGlossary,
  translationQueryKeys,
  type TranslationLocale,
} from '../../api/endpoints/translate'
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
      <div data-testid="glossary-modal" className="space-y-3 text-xs">
        {!readOnly && (
          <form
            onSubmit={(e) => void handleAdd(e)}
            className="grid grid-cols-1 gap-2 rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] p-2.5 sm:grid-cols-[1fr_92px_1fr_auto]"
          >
            <input
              value={sourceTerm}
              onChange={(e) => setSourceTerm(e.target.value)}
              placeholder={ct('glossary.sourcePlaceholder')}
              aria-label={ct('glossary.sourceTerm')}
              className="h-7 rounded-[5px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
            />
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
            <input
              value={targetTerm}
              onChange={(e) => setTargetTerm(e.target.value)}
              placeholder={ct('glossary.targetPlaceholder')}
              aria-label={ct('glossary.targetTerm')}
              className="h-7 rounded-[5px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
            />
            <Button
              size="xs"
              type="submit"
              variant="primary"
              disabled={saving || !sourceTerm.trim() || !targetTerm.trim()}
            >
              <Plus className="h-3 w-3" />
              <span>{ct('glossary.addTerm')}</span>
            </Button>
          </form>
        )}

        <div className="max-h-64 divide-y divide-[var(--line)] overflow-y-auto rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)]">
          {glossaryQuery.isError ? (
            <div
              data-testid="glossary-query-error"
              role="alert"
              className="flex items-center gap-2 p-4 text-xs text-[var(--danger)]"
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span className="min-w-0 flex-1">{m18t('errorBody')}</span>
              <Button size="xs" variant="secondary" onClick={() => void glossaryQuery.refetch()}>
                {m18t('retry')}
              </Button>
            </div>
          ) : terms.length === 0 ? (
            <div className="p-6 text-center text-xs text-[var(--ink-3)]">
              {ct('glossary.empty')}
            </div>
          ) : (
            terms.map((term) => (
              <div
                key={term.id}
                data-testid={`glossary-term-${term.id}`}
                className="flex items-center justify-between gap-2 px-3 py-2"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <Lock className="h-3 w-3 shrink-0 text-[var(--ink-3)]" />
                  <span className="truncate font-mono text-[11px] font-medium text-[var(--ink)]">
                    {term.source_term}
                  </span>
                  <span className="text-[var(--ink-3)]">→</span>
                  <span className="truncate font-medium text-[var(--signal)]">
                    {term.target_term}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="font-mono text-[10px] text-[var(--ink-3)]">
                    {term.target_locale === 'zh-CN' ? '中文' : 'EN'}
                  </span>
                  {!readOnly && (
                    <button
                      type="button"
                      aria-label={`Delete term ${term.source_term}`}
                      onClick={() => void handleDelete(term.id)}
                      className="rounded-[4px] p-1 text-[var(--ink-3)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)] cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </Modal>
  )
}
