import { useEffect, useRef, useState } from 'react'
import { Check, Plus, X } from 'lucide-react'
import { AssetField } from '../../components/page/AssetChooser'
import { Part, Say } from '../../components/page/Part'
import { Question } from '../../components/page/Question'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Input, Textarea } from '../../components/ui/Input'
import { PageFrame } from '../../components/ui/PageFrame'
import { useI18nStore } from '../../i18n'
import { categoryName, promptCategories, useDeskCopy } from '../../i18n/playbookDeskCopy'
import { Stars } from '../vault/place/Stars'
import type { Card } from './CardParts'
import { snapshot, type Input as CardInput } from './useCardActions'
import { templateFields } from './promptTemplate'

const split = (s: string, delimiter: RegExp) =>
  s
    .split(delimiter)
    .map((x) => x.trim())
    .filter(Boolean)
function initial(card: Card | undefined, prompt: boolean) {
  const c: CardInput = card ? snapshot(card) : prompt ? { title: '', template_body: '' } : { title: '' }
  const p = 'template_body' in c ? c : undefined
  const a = 'template_body' in c ? undefined : c
  return {
    title: c.title,
    summary: c.summary ?? '',
    rating: c.rating ?? 4,
    tags: c.tags?.join(', ') ?? '',
    body: p?.template_body ?? '',
    category: p?.category ?? 'prototype',
    avoid: p?.negative_constraints ?? '',
    model: p?.model_hint ?? '',
    example: p?.proof_asset_id ? [p.proof_asset_id] : ([] as string[]),
    steps: a?.user_flow?.join('\n') ?? '',
    checks: a?.acceptance?.join('\n') ?? '',
    layout: a?.layout_notes_md ?? '',
    html: a?.snippet_html ?? '',
    assets: a?.source_asset_ids ?? ([] as string[]),
    states: Object.entries(a?.states_matrix ?? {}),
  }
}

export function CardForm({
  card,
  prompt,
  save,
  cancel,
  pending,
  error,
}: {
  card?: Card
  prompt: boolean
  save: (input: CardInput) => void
  cancel: () => void
  pending: boolean
  error: boolean
}) {
  const t = useDeskCopy()
  const zh = useI18nStore((s) => s.locale === 'zh-CN')
  const drawer = prompt ? 'prompts' : 'patterns'
  const [base] = useState(() => initial(card, prompt))
  const [draft, set] = useState(base)
  const [confirm, setConfirm] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const dirty = JSON.stringify(base) !== JSON.stringify(draft)
  const leave = () => (dirty ? setConfirm(true) : cancel())
  const invalid = draft.states.some(
    ([key], i) => !key.trim() || draft.states.some(([k], j) => i !== j && k.trim() === key.trim()),
  )
  const valid = draft.title.trim() && (!prompt || draft.body.trim()) && !invalid
  useEffect(() => {
    form.current?.querySelector('input')?.focus({ preventScroll: true })
  }, [])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.isComposing || confirm || pending || document.querySelector('[role=listbox],[role=dialog]'))
        return
      if ((e.metaKey || e.ctrlKey) && ['s', 'Enter'].includes(e.key)) {
        e.preventDefault()
        form.current?.requestSubmit()
      } else if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        if (dirty) setConfirm(true)
        else cancel()
      }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [cancel, confirm, dirty, pending])
  const submit = () => {
    if (!valid || pending) return
    const common = {
      title: draft.title,
      summary: draft.summary,
      tags: split(draft.tags, /[,，]/),
      rating: draft.rating,
    }
    if (prompt) {
      const old = card && 'template_body' in card ? card : undefined
      save({
        ...common,
        template_body: draft.body,
        category: draft.category,
        negative_constraints: draft.avoid,
        model_hint: draft.model,
        proof_asset_id: draft.example[0] ?? '',
        ...(old
          ? {
              variables:
                old.builtin && !old.modified ? templateFields(draft.body, old.variables) : undefined,
              target_surface: old.target_surface,
              proof_screen_id: old.proof_screen_id ?? '',
            }
          : {}),
      })
    } else
      save({
        ...common,
        user_flow:
          card && 'user_flow' in card && base.steps === draft.steps
            ? card.user_flow
            : split(draft.steps, /\n/),
        acceptance:
          card && 'acceptance' in card && base.checks === draft.checks
            ? card.acceptance
            : split(draft.checks, /\n/),
        layout_notes_md: draft.layout,
        snippet_html: draft.html,
        states_matrix: Object.fromEntries(draft.states.map(([k, v]) => [k.trim(), v])),
        source_asset_ids: draft.assets,
      })
  }
  type Text = Exclude<keyof typeof draft, 'states' | 'rating' | 'assets' | 'example'>
  /** Its name in the column on the left, like the part of the card it becomes. */
  const field = (key: Text, label: string, rows = 1, note?: string, mono = false) => {
    const props = { 'aria-label': label, value: draft[key], mono, 'data-testid': `pb-${prompt ? 'prompt' : 'pattern'}-${key}-input` }
    return (
      <Part name={label} note={note}>
        <div className="py-1.5">
          {rows > 1
            ? <Textarea {...props} rows={rows} onChange={(e) => set({ ...draft, [key]: e.currentTarget.value })} />
            : <Input {...props} size="lg" onChange={(e) => set({ ...draft, [key]: e.currentTarget.value })} />}
        </div>
      </Part>
    )
  }
  const setState = (at: number, side: 0 | 1, value: string) => set({ ...draft, states: draft.states.map((pair, i): [string, string] => (i !== at ? pair : side ? [pair[0], value] : [value, pair[1]])) })
  return (
    <PageFrame testId="playbook-page" title={card ? card.title : t(prompt ? 'newPrompt' : 'newPattern')} way={[{ id: 'playbook', label: t(drawer), onClick: leave }]}
      main={{ label: t(error ? 'retry' : 'save'), icon: <Check size={16} strokeWidth={2.2} />, keys: ['mod', 'S'], disabled: !valid || pending, onClick: () => form.current?.requestSubmit(), testId: prompt ? 'pb-prompt-submit-btn' : 'pb-pattern-submit-btn' }}
      toolbar={<p className="weft-page-about">{t(card ? 'editing' : prompt ? 'emptyPrompts' : 'emptyPatterns')}</p>}
      actions={<button type="button" className="weft-tool" disabled={pending} aria-label={t('cancel')} onClick={leave}><X size={16} strokeWidth={1.8} /><span>{t('cancel')}</span></button>}>
      <form ref={form} className="weft-sheet" data-narrow="" data-testid="pb-card-form" onSubmit={(e) => { e.preventDefault(); submit() }}>
        {error && <div className="pt-4"><Say tone="bad" role="alert">{t('writeError')}</Say></div>}
        {field('title', t('title'))}
        {field('summary', t('summary'), 2)}
        {prompt ? (
          <>
            {field('body', t('prompts'), 6, t('bodyHelp'))}
            {field('avoid', t('avoid'), 3)}
            <Part name={t('category')}>
              <div className="max-w-60 py-1.5"><CustomSelect className="w-full" ariaLabel={t('category')} value={draft.category} onChange={(category) => set({ ...draft, category })} options={promptCategories.map((value) => ({ value, label: categoryName(value, zh) }))} /></div>
            </Part>
            {field('model', t('model'))}
            <Part name={t('proof')}><AssetField single label={t('proof')} chosen={draft.example} onChange={(example) => set({ ...draft, example })} /></Part>
          </>
        ) : (
          <>
            {field('steps', t('steps'), 5, t('perLine'))}
            <Part name={t('states')} note={t('statesHelp')}>
              {draft.states.map((pair, i) => (
                <div key={i} className="flex items-center gap-2 py-1">
                  <Input size="lg" wrapperClassName="w-28" className="!w-28 flex-none" aria-label={`${t('stateName')} ${i + 1}`} placeholder="default" value={pair[0]} onChange={(e) => setState(i, 0, e.currentTarget.value)} />
                  <Input size="lg" aria-label={`${t('stateText')} ${i + 1}`} value={pair[1]} onChange={(e) => setState(i, 1, e.currentTarget.value)} />
                  <button type="button" className="weft-icon-btn" aria-label={`${t('remove')} ${pair[0] || i + 1}`} onClick={() => set({ ...draft, states: draft.states.filter((_, j) => i !== j) })}><X size={16} /></button>
                </div>
              ))}
              {invalid && <Say tone="bad" role="alert">{t('statesClash')}</Say>}
              <button type="button" className="weft-more" onClick={() => set({ ...draft, states: [...draft.states, ['', '']] })}><Plus size={15} aria-hidden="true" />{t('addState')}</button>
            </Part>
            {field('layout', t('layout'), 4, 'Markdown')}
            {field('html', t('example'), 4, 'HTML', true)}
            {field('checks', t('checks'), 4, t('perLine'))}
            <Part name={t('sources')}><AssetField label={t('sources')} chosen={draft.assets} onChange={(assets) => set({ ...draft, assets })} /></Part>
          </>
        )}
        {field('tags', t('tags'), 1, t('tagsHelp'))}
        <Part name={t('rating')}><div className="py-2"><Stars value={draft.rating} onRate={(rating) => set({ ...draft, rating })} /></div></Part>
      </form>
      {confirm && <Question testId="pb-discard" title={t('discardAsk')} body={t('discardBody')} yes={t('discard')} onYes={cancel} onNo={() => setConfirm(false)} />}
    </PageFrame>
  )
}
