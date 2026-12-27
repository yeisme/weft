import { useState } from 'react'
import { Copy, SendHorizontal } from 'lucide-react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { renderPromptRecipe, type PromptRecipeDTO } from '../../api/endpoints/playbook'
import { Part, Say } from '../../components/page/Part'
import { Button } from '../../components/ui/Button'
import { useI18nStore } from '../../i18n'
import { useDeskCopy } from '../../i18n/playbookDeskCopy'
import { CardPage, type OpenCard } from './CardPage'
import { PromptText } from './PromptText'
import { finishedParts, templateFields, type Values } from './promptTemplate'
import { IntoDocument, References, sendToAgent, useCopyText } from './SheetActions'

/** A prompt with gaps. They are filled where they stand, and what comes of it is below. */
export function PromptSheet({ card, ...page }: OpenCard<PromptRecipeDTO>) {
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
  const send = () => { if (!use.isPending) use.mutate('send') }
  const gaps = templateFields(card.template_body, card.variables).length > 0
  return (
    <CardPage card={card} {...page} testId="pb-render-modal"
      main={{ label: t('send'), icon: <SendHorizontal size={15} />, onClick: send, keys: ['mod', 'Enter'], disabled: use.isPending, testId: 'pb-render-submit-btn' }}
      tools={(
        <>
          <button type="button" className="weft-tool" aria-label={t('copy')} disabled={use.isPending} onClick={() => use.mutate('copy')}><Copy size={16} strokeWidth={1.8} /><span>{t('copy')}</span></button>
          <IntoDocument text={finish} />
        </>
      )}>
      {use.isError && <div className="pt-4"><Say tone="bad" role="alert">{t('useError')}<Button size="sm" onClick={() => use.mutate(use.variables!)}>{t('retry')}</Button></Say></div>}
      <Part name={t('prompts')} note={gaps && t('fillIn')}>
        <div className="py-2" onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }}>
          <PromptText card={card} values={values} onChange={setValues} />
        </div>
      </Part>
      {card.negative_constraints && <Part name={t('avoid')}><p className="weft-running whitespace-pre-wrap">{card.negative_constraints}</p></Part>}
      <Part name={t('result')}>
        <p data-testid="pb-rendered-output" className="weft-running whitespace-pre-wrap">
          {finishedParts(card, values).map((part, i) => (part.filled ? <mark key={i} className="pb-filled">{part.text}</mark> : part.text))}
        </p>
      </Part>
      {card.model_hint && <Part name={t('model')}><p className="weft-running">{card.model_hint}</p></Part>}
      {card.proof_asset_id && <Part name={t('proof')}><References ids={[card.proof_asset_id]} /></Part>}
    </CardPage>
  )
}
