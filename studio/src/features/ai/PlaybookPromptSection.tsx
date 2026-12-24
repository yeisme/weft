import { queryClient } from '../../state/queryClient'
import { useContext, useEffect, useRef, useState } from 'react'
import { useMutation, QueryClientContext } from '@tanstack/react-query'
import { renderPromptRecipe, type PromptRecipeDTO } from '../../api/endpoints/playbook'
import { useI18nStore } from '../../i18n'
import { useDeskCopy } from '../../i18n/playbookDeskCopy'
import { Button } from '../../components/ui/Button'
import { PromptField } from '../playbook/PromptText'
import { fieldValue, templateFields, type Values } from '../playbook/promptTemplate'
import { usePlaybookPromptRecipes } from './usePlaybookRecipes'

export function PlaybookPromptSection({
  open,
  onSelect,
}: {
  open: boolean
  onSelect: (text: string) => void
}) {
  const t = useDeskCopy()
  const locale = useI18nStore((s) => s.locale)
  const [q, setQ] = useState('')
  const [chosen, choose] = useState<PromptRecipeDTO>()
  const [values, setValues] = useState<Values>({})
  const fields = chosen ? templateFields(chosen.template_body, chosen.variables) : []
  const root = useRef<HTMLDivElement>(null)
  const qc = useContext(QueryClientContext) ?? queryClient
  const prompts = usePlaybookPromptRecipes(open, locale, q, qc)
  useEffect(() => {
    if (open) root.current?.querySelector<HTMLElement>('input,textarea,[role=combobox]')?.focus()
  }, [open, chosen])
  const insert = useMutation(
    {
      mutationFn: (card: PromptRecipeDTO) => renderPromptRecipe(card.id, values, locale),
      onSuccess: (res) => {
        onSelect(res.rendered)
        void qc.invalidateQueries({ queryKey: ['playbook-prompts'] })
      },
    },
    qc,
  )
  return (
    <div ref={root} className="space-y-2">
      {chosen ? (
        <>
          <h3 className="font-medium">{chosen.title}</h3>
          {fields.map((field, i) => (
            <div
              key={field.name}
              className="pb-field space-y-1"
              onKeyDownCapture={(e) => {
                if (
                  e.key !== 'Enter' ||
                  e.shiftKey ||
                  e.nativeEvent.isComposing ||
                  i !== fields.length - 1 ||
                  insert.isPending
                )
                  return
                if ((e.target as HTMLElement).closest('[aria-expanded=true],[role=listbox]')) return
                e.preventDefault()
                e.stopPropagation()
                insert.mutate(chosen)
              }}
            >
              <div>{field.label || field.name}</div>
              <PromptField
                field={field}
                value={fieldValue(values, field.name)}
                change={(text) => setValues({ ...values, [field.name]: text })}
              />
            </div>
          ))}
          <div className="flex gap-2">
            <Button
              size="md"
              className="max-md:h-11"
              disabled={insert.isPending}
              variant="primary"
              onClick={() => insert.mutate(chosen)}
            >
              {t('insert')}
            </Button>
            <Button
              size="md"
              className="max-md:h-11"
              disabled={insert.isPending}
              onClick={() => {
                choose(undefined)
                setValues({})
                insert.reset()
              }}
            >
              {t('back')}
            </Button>
          </div>
        </>
      ) : (
        <>
          <input
            type="search"
            className="weft-field min-h-11 w-full rounded-[var(--radius-control)] px-2"
            aria-label={t('search')}
            placeholder={t('search')}
            value={q}
            onChange={(e) => setQ(e.currentTarget.value)}
          />
          {prompts.isPending ? (
            <div aria-busy="true" className="h-20 bg-[var(--bg-well)]" />
          ) : prompts.isError ? (
            <p role="alert">
              {t('loadError')}{' '}
              <Button size="md" className="max-md:h-11" onClick={() => void prompts.refetch()}>
                {t('retry')}
              </Button>
            </p>
          ) : !prompts.data.length ? (
            <p>{t('noMatches')}</p>
          ) : (
            prompts.data.map((card) => (
              <button
                type="button"
                key={card.id}
                data-testid={'prompt-playbook-' + card.slug}
                className="block min-h-11 w-full rounded-[var(--radius-control)] px-2 text-left hover:bg-[var(--bg-hover)]"
                disabled={insert.isPending}
                onClick={() => {
                  if (templateFields(card.template_body, card.variables).length) {
                    insert.reset()
                    choose(card)
                  } else insert.mutate(card)
                }}
              >
                <span className="block truncate font-medium">{card.title}</span>
                <span className="block truncate text-[var(--ink-3)]">
                  {card.summary || card.template_body}
                </span>
              </button>
            ))
          )}
        </>
      )}
      {insert.isError && (
        <p role="alert">
          {t('useError')}{' '}
          <Button size="md" className="max-md:h-11" onClick={() => insert.mutate(insert.variables!)}>
            {t('retry')}
          </Button>
        </p>
      )}
    </div>
  )
}
