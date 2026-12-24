import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { renderPromptRecipe, type PromptRecipeDTO } from '../../api/endpoints/playbook'
import { Button } from '../../components/ui/Button'
import { useI18nStore } from '../../i18n'
import { useDeskCopy } from '../../i18n/playbookDeskCopy'
import { PromptText } from './PromptText'
import { finishedParts, templateFields, type Values } from './promptTemplate'
import { IntoDocument, References, sendToAgent, useCopyText } from './SheetActions'

export function PromptSheet({ card }: { card: PromptRecipeDTO }) {
  const t = useDeskCopy()
  const locale = useI18nStore((s) => s.locale)
  const [values, setValues] = useState<Values>({})
  const qc = useQueryClient()
  const copy = useCopyText()
  // The server fills the prompt in once more when it is used: that is what counts a use.
  const finish = async () => {
    const res = await renderPromptRecipe(card.id, values, locale)
    void qc.invalidateQueries({ queryKey: ['playbook-prompts'] })
    return res.rendered
  }
  const use = useMutation({
    mutationFn: async (action: 'send' | 'copy') => {
      const text = await finish()
      if (action === 'send') sendToAgent(text)
      else await copy(text)
    },
  })
  const fields = templateFields(card.template_body, card.variables)
  return (
    <div data-testid="pb-render-modal" className="@container">
      <div className="grid items-start gap-x-8 gap-y-5 @min-[640px]:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-5">
          <PromptText card={card} values={values} onChange={setValues} />
          {fields.length > 0 && (
            <p className="at-caption flex items-center gap-1.5 max-md:hidden">
              <kbd className="weft-kbd">Enter</kbd> {t('fill')} <kbd className="weft-kbd">Tab</kbd> {t('nextField')}
            </p>
          )}
          {card.negative_constraints && (
            <section className="space-y-1">
              <h3 className="at-title">{t('avoid')}</h3>
              <p className="whitespace-pre-wrap text-[var(--ink-2)]">{card.negative_constraints}</p>
            </section>
          )}
          {card.model_hint && (
            <p className="at-caption">
              {t('model')} · {card.model_hint}
            </p>
          )}
          {card.proof_asset_id && (
            <section className="space-y-2">
              <h3 className="at-title">{t('proof')}</h3>
              <References ids={[card.proof_asset_id]} />
            </section>
          )}
        </div>
        <section className="at-well min-w-0 space-y-3 rounded-[var(--radius-card)] p-4">
          <h3 className="at-caption">{t('result')}</h3>
          <p data-testid="pb-rendered-output" className="whitespace-pre-wrap leading-[1.75]">
            {finishedParts(card, values).map((part, i) =>
              part.filled ? (
                <mark key={i} className="pb-filled">
                  {part.text}
                </mark>
              ) : (
                part.text
              ),
            )}
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button
              variant="primary"
              size="md"
              className="max-md:h-11"
              data-testid="pb-render-submit-btn"
              disabled={use.isPending}
              onClick={() => use.mutate('send')}
            >
              {t('send')}
            </Button>
            <Button size="md" className="max-md:h-11" disabled={use.isPending} onClick={() => use.mutate('copy')}>
              {t('copy')}
            </Button>
            <IntoDocument text={finish} />
          </div>
          {use.isError && (
            <p role="alert">
              {t('useError')}{' '}
              <Button size="sm" className="max-md:h-11" onClick={() => use.mutate(use.variables!)}>
                {t('retry')}
              </Button>
            </p>
          )}
        </section>
      </div>
    </div>
  )
}
