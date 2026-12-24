import { useState, useEffect } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import * as api from '../../api/endpoints/playbook'
import { dispatchRegisterUndo, useUndoStore } from '../../state/undoStore'
import { useUIStore } from '../../state/ui'
import { useDeskCopy } from '../../i18n/playbookDeskCopy'
import { Button } from '../../components/ui/Button'
import type { Card } from './CardParts'

export type Input = api.PromptRecipeInput | api.PatternCardInput

export function snapshot(card: Card): Input {
  const common = { title: card.title, summary: card.summary, tags: card.tags, rating: card.rating }
  if ('template_body' in card)
    return {
      ...common,
      template_body: card.template_body,
      category: card.category,
      variables: card.variables,
      negative_constraints: card.negative_constraints ?? '',
      target_surface: card.target_surface,
      model_hint: card.model_hint ?? '',
      proof_asset_id: card.proof_asset_id ?? '',
      proof_screen_id: card.proof_screen_id ?? '',
    }
  return {
    ...common,
    user_flow: card.user_flow,
    states_matrix: card.states_matrix,
    layout_notes_md: card.layout_notes_md,
    acceptance: card.acceptance,
    snippet_html: card.snippet_html ?? '',
    source_asset_ids: card.source_asset_ids,
  }
}
function write(input: Input, id?: string) {
  if ('template_body' in input)
    return id ? api.updatePromptRecipe(id, input) : api.createPromptRecipe(input)
  return id ? api.updatePatternCard(id, input) : api.createPatternCard(input)
}

type Action = { kind: 'save'; input: Input; card?: Card } | { kind: 'delete' | 'reset'; card: Card }
export function useCardActions(onFinish: (card: Card, action: Action['kind']) => void) {
  const qc = useQueryClient()
  const t = useDeskCopy()
  const [undoId, setUndoId] = useState('')
  const mutation = useMutation({
    mutationFn: async (action: Action) => {
      const old = action.card
      const prompt = old
        ? 'template_body' in old
        : action.kind === 'save' && 'template_body' in action.input
      const remove = prompt ? api.deletePromptRecipe : api.deletePatternCard
      const restore = prompt ? api.restorePromptRecipe : api.restorePatternCard
      const reset = prompt ? api.resetPromptRecipe : api.resetPatternCard
      const key = prompt ? 'playbook-prompts' : 'playbook-patterns'
      const refresh = () => qc.invalidateQueries({ queryKey: [key] })
      const apply = async () => {
        if (action.kind === 'save') return write(action.input, old?.id)
        if (action.kind === 'reset') return reset(action.card.id)
        await remove(action.card.id)
        return action.card
      }
      const result = await apply()
      const undo = async () => {
        if (!old) await remove(result.id)
        else if (action.kind === 'delete') await restore(old.id)
        else if (old.builtin && !old.modified) {
          await reset(old.id)
          if (result.rating !== old.rating)
            await (prompt ? api.updatePromptRecipe : api.updatePatternCard)(old.id, { rating: old.rating })
        } else await write(snapshot(old), old.id)
        await refresh()
      }
      const redo = async () => {
        if (!old) await restore(result.id)
        else await apply()
        await refresh()
      }
      const id = 'playbook-' + crypto.randomUUID()
      dispatchRegisterUndo({
        id,
        label: t(action.kind === 'delete' ? 'deleted' : 'saved') + ' · ' + result.title,
        undo,
        redo,
      })
      setUndoId(id)
      onFinish(result, action.kind)
      await refresh()
    },
    onError: () => useUIStore.getState().pushToast({ tone: 'error', title: t('writeError') }),
  })
  return { mutation, undoId }
}

export function UndoToast({ id }: { id: string }) {
  const t = useDeskCopy()
  const last = useUndoStore((s) => s.past.at(-1))
  const [expired, setExpired] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setExpired(true), 8000)
    return () => clearTimeout(timer)
  }, [])
  if (expired || last?.id !== id) return null
  return (
    <div
      role="status"
      className="at-float bg-[var(--bg-elevated)] fixed bottom-24 right-4 z-50 flex max-w-[calc(100vw-2rem)] items-center gap-3 rounded-[var(--radius-card)] px-3 py-1 text-sm"
    >
      <span className="truncate">{last.label}</span>
      <Button
        size="md"
        className="max-md:h-11"
        onClick={() => {
          const s = useUndoStore.getState()
          if (s.past.at(-1)?.id === id)
            void s
              .undo()
              .catch(() => useUIStore.getState().pushToast({ tone: 'error', title: t('writeError') }))
        }}
      >
        {t('undo')}
      </Button>
    </div>
  )
}
