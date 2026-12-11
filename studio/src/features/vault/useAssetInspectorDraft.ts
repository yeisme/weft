import { useMemo, useState } from 'react'
import type { AssetDTO } from '../../api/types.gen'

export interface AssetInspectorDraft {
  key: string
  title: string
  summary: string
  note: string
  suggested: string[]
  confirmDel: boolean
}

const EMPTY_DRAFT: AssetInspectorDraft = { key: '', title: '', summary: '', note: '', suggested: [], confirmDel: false }

function draftFor(asset: AssetDTO | undefined): AssetInspectorDraft {
  if (!asset) return EMPTY_DRAFT
  return {
    key: `${asset.id}:${asset.revision}`,
    title: asset.title ?? '',
    summary: asset.summary ?? '',
    note: asset.note ?? '',
    suggested: [],
    confirmDel: false,
  }
}

/**
 * Editable fields of the inspector (title, summary, note, AI tag suggestions, delete confirmation).
 * A draft is keyed by `assetId:revision`; when the asset changes, the stored draft is dropped and
 * the server values are shown again.
 */
export function useAssetInspectorDraft(asset: AssetDTO | undefined) {
  const base = useMemo(() => draftFor(asset), [asset])
  const [draftState, setDraftState] = useState<AssetInspectorDraft>(EMPTY_DRAFT)
  const activeDraft = draftState.key === base.key ? draftState : base

  const patch = (changes: Partial<AssetInspectorDraft>) =>
    setDraftState({ ...activeDraft, ...changes })

  return { activeDraft, patch, resetDraft: () => setDraftState(EMPTY_DRAFT) }
}
