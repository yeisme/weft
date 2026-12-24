import { useEffect, useRef, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Modal } from '../../components/ui/Modal'
import { categoryName, promptCategories, useDeskCopy } from '../../i18n/playbookDeskCopy'
import { useI18nStore } from '../../i18n'
import type { Card } from './CardParts'
import { snapshot, type Input } from './useCardActions'
import { templateFields } from './promptTemplate'

const split = (s: string, delimiter: RegExp) =>
  s
    .split(delimiter)
    .map((x) => x.trim())
    .filter(Boolean)
function initial(card: Card | undefined, prompt: boolean) {
  const c: Input = card ? snapshot(card) : prompt ? { title: '', template_body: '' } : { title: '' }
  const p = 'template_body' in c ? c : undefined
  const a = 'template_body' in c ? undefined : c
  return {
    title: c.title,
    summary: c.summary ?? '',
    rating: String(c.rating ?? 4),
    tags: c.tags?.join(', ') ?? '',
    body: p?.template_body ?? '',
    category: p?.category ?? 'prototype',
    avoid: p?.negative_constraints ?? '',
    model: p?.model_hint ?? '',
    example: p?.proof_asset_id ?? '',
    steps: a?.user_flow?.join('\n') ?? '',
    checks: a?.acceptance?.join('\n') ?? '',
    layout: a?.layout_notes_md ?? '',
    html: a?.snippet_html ?? '',
    assets: a?.source_asset_ids?.join(', ') ?? '',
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
  save: (input: Input) => void
  cancel: () => void
  pending: boolean
  error: boolean
}) {
  const t = useDeskCopy()
  const zh = useI18nStore((s) => s.locale === 'zh-CN')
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
    form.current?.querySelector('input')?.focus()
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
      rating: Number(draft.rating),
    }
    if (prompt) {
      const old = card && 'template_body' in card ? card : undefined
      save({
        ...common,
        template_body: draft.body,
        category: draft.category,
        negative_constraints: draft.avoid,
        model_hint: draft.model,
        proof_asset_id: draft.example,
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
        source_asset_ids: split(draft.assets, /[,，]/),
      })
  }
  const input = 'weft-field min-h-9 max-md:min-h-11 w-full min-w-0 rounded-[var(--radius-control)] p-2 text-sm'
  const field = (key: Exclude<keyof typeof draft, 'states'>, label: string, rows = 1) => {
    const props = {
      className: input,
      value: draft[key],
      'data-testid': 'pb-' + (prompt ? 'prompt' : 'pattern') + '-' + key + '-input',
    }
    const update = (value: string) => set({ ...draft, [key]: value })
    return (
      <label className="block space-y-1">
        <span>{label}</span>
        {rows > 1 ? (
          <textarea {...props} rows={rows} onChange={(e) => update(e.currentTarget.value)} />
        ) : (
          <input {...props} onChange={(e) => update(e.currentTarget.value)} />
        )}
      </label>
    )
  }
  return (
    <form
      ref={form}
      className="space-y-4 text-xs"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <h2 className="at-section">{t(card ? 'edit' : prompt ? 'newPrompt' : 'newPattern')}</h2>
      {field('title', t('title'))}
      {field('summary', t('summary'), 2)}
      {prompt ? (
        <>
          <CustomSelect
            ariaLabel={t('category')}
            value={draft.category}
            onChange={(category) => set({ ...draft, category })}
            options={promptCategories.map((value) => ({ value, label: categoryName(value, zh) }))}
          />
          {field('body', t('body'), 6)}
          {field('avoid', t('avoid'), 3)}
          {field('model', t('model'))}
          {field('example', t('example'))}
        </>
      ) : (
        <>
          {field('steps', t('steps') + (zh ? '（每行一步）' : ' (one per line)'), 5)}
          <fieldset className="min-w-0 space-y-2">
            <legend>{t('states')}</legend>
            {draft.states.map((pair, i) => (
              <div key={i} className="flex flex-wrap gap-2">
                {pair.map((value, j) => (
                  <input
                    key={j}
                    aria-label={
                      (j === 0 ? (zh ? '状态名称' : 'State name') : zh ? '状态说明' : 'Description') +
                      ' ' +
                      (i + 1)
                    }
                    placeholder={j === 0 ? 'default' : zh ? '状态说明' : 'Description'}
                    className={input + (j ? ' flex-[3_1_12rem]' : ' flex-[1_1_6rem]')}
                    value={value}
                    onChange={(e) => {
                      const states = draft.states.slice()
                      states[i] = [...pair]
                      states[i][j] = e.currentTarget.value
                      set({ ...draft, states })
                    }}
                  />
                ))}
                <Button
                  size="md"
                  className="max-md:h-11"
                  onClick={() => set({ ...draft, states: draft.states.filter((_, j) => i !== j) })}
                >
                  {t('remove')}
                </Button>
              </div>
            ))}
            {invalid && (
              <p role="alert">{zh ? '请填写不重复的状态名称' : 'Give each state a unique name'}</p>
            )}
            <Button size="md" className="max-md:h-11" onClick={() => set({ ...draft, states: [...draft.states, ['', '']] })}>
              {zh ? '添加状态' : 'Add state'}
            </Button>
          </fieldset>
          {field('layout', t('layout') + ' · Markdown', 4)}
          {field('html', 'HTML', 4)}
          {field('checks', t('checks') + (zh ? '（每行一项）' : ' (one per line)'), 4)}
          {field('assets', t('assets'))}
        </>
      )}
      {field('tags', t('tags'))}
      <CustomSelect
        ariaLabel={t('rating')}
        value={draft.rating}
        options={[0, 1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: t('rating') + ' ' + n }))}
        onChange={(rating) => set({ ...draft, rating })}
      />
      {error && <p role="alert">{t('writeError')}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="submit"
          variant="primary"
          size="md"
          className="max-md:h-11"
          disabled={!valid || pending}
          data-testid={prompt ? 'pb-prompt-submit-btn' : 'pb-pattern-submit-btn'}
        >
          {t(error ? 'retry' : 'save')} · ⌘S
        </Button>
        <Button size="md" className="max-md:h-11" disabled={pending} onClick={leave}>
          {t('cancel')} · Esc
        </Button>
      </div>
      <Modal open={confirm} title={t('discard') + '?'} onClose={() => setConfirm(false)}>
        <Button size="md" className="max-md:h-11" onClick={() => setConfirm(false)}>
          {t('keep')}
        </Button>
        <Button size="md" className="max-md:h-11" variant="danger" onClick={cancel}>
          {t('discard')}
        </Button>
      </Modal>
    </form>
  )
}
