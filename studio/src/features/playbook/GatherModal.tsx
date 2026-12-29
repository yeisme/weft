import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { synthesizePlaybook } from '../../api/endpoints/playbook'
import { listTags } from '../../api/endpoints/tags'
import { Say } from '../../components/page/Part'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Field, Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { useI18nStore } from '../../i18n'
import { useDeskCopy } from '../../i18n/playbookDeskCopy'
import { useCards, useTagWords } from './playbookPlaces'

/** Puts everything with a tag, or everything a search finds, into one new document. */
export function GatherModal({ tag: first, onClose }: { tag?: string; onClose: () => void }) {
  const t = useDeskCopy()
  const locale = useI18nStore((s) => s.locale)
  const word = useTagWords()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const cards = useCards('patterns').data?.items
  const library = useQuery({ queryKey: ['tags'], queryFn: ({ signal }) => listTags(signal), staleTime: 20_000 }).data?.items
  const tags = [...new Set([...(cards ?? []).flatMap((card) => card.tags ?? []), ...(library ?? []).map((item) => (item.ns && item.ns !== 'tag' ? `${item.ns}:${item.value}` : item.value))])].filter((tag) => !/^(lang|site|fmt|mime):/.test(tag))
  const [tag, setTag] = useState(first ?? '')
  const [query, setQuery] = useState('')
  const gather = useMutation({
    mutationFn: () => synthesizePlaybook({ tag: query.trim() ? undefined : tag, query: query.trim() || undefined, title: t('gatherTitle').replace('{about}', query.trim() || word(tag)), save_as_build: true, locale }),
    onSuccess: (made) => {
      void qc.invalidateQueries({ predicate: (q) => /project/.test(String(q.queryKey[0])) })
      onClose()
      if (made.project_id) navigate(`/build/${encodeURIComponent(made.project_id)}`)
    },
  })
  const ready = Boolean(tag || query.trim())
  const submit = (e: FormEvent) => { e.preventDefault(); if (ready && !gather.isPending) gather.mutate() }
  return (
    <Modal open onClose={onClose} title={t('gather')} subtitle={t('gatherAbout')} widthClass="max-w-md">
      <form className="grid gap-4" onSubmit={submit} data-testid="pb-synth-modal">
        <Field label={t('gatherTag')} as="div"><CustomSelect searchable className="w-full" ariaLabel={t('gatherTag')} dataTestId="pb-synth-tag-input" placeholder={t('gatherPick')} value={tag} onChange={setTag} options={tags.map((value) => ({ value, label: word(value) }))} /></Field>
        <Field label={t('gatherQuery')}><Input data-testid="pb-synth-query-input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('optional')} /></Field>
        {gather.isError && <Say tone="bad" role="alert">{t('writeError')}</Say>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t('cancel')}</Button>
          <Button type="submit" variant="primary" data-testid="pb-synth-run-btn" disabled={!ready} loading={gather.isPending}>{t('gatherGo')}</Button>
        </div>
      </form>
    </Modal>
  )
}
