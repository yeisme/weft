import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { restoreTrash } from '../../../api/endpoints/trash'
import { addCollectionItem, deleteAsset, formatTagLabel, listAssets, patchAsset, removeCollectionItem } from '../../../api/endpoints/vault'
import { formatActionError } from '../../../api/errorMessage'
import type { AssetDTO } from '../../../api/types.gen'
import { useI18n } from '../../../i18n'
import { useUIStore } from '../../../state/ui'
import { isLoose } from './loose'

/** What became of a thing. */
export type Fate = 'kept' | 'filed' | 'skipped' | 'trashed'
interface Step { asset: AssetDTO; fate: Fate; folderId?: string }

/** The loose things of the library as a pile: the one on top, what can be done with it, and the way back. */
export function useSorting(assets: readonly AssetDTO[], { readOnly, onMutated }: { readOnly: boolean; onMutated: () => void }) {
  const { t } = useI18n()
  const pushToast = useUIStore((s) => s.pushToast)
  const reducedMotion = useUIStore((s) => s.reducedMotion)
  // What was loose when it was opened. The library behind it changes with every step, the pile does not.
  const [first] = useState(() => assets.filter(isLoose))
  const more = useQuery({ queryKey: ['vault', 'loose'], queryFn: ({ signal }) => listAssets({ stage: 'spark', limit: 60 }, signal), enabled: !first.length, staleTime: 10_000 })
  const [own, setOwn] = useState<AssetDTO[] | null>(first.length ? first : null)
  const pile = own ?? (more.data?.items ?? []).filter(isLoose)
  const [steps, setSteps] = useState<Step[]>([])
  const [leaving, setLeaving] = useState<Fate | null>(null)
  const [busy, setBusy] = useState(false)
  const timer = useRef(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const current = pile[0] as AssetDTO | undefined
  const locked = busy || leaving !== null

  const leave = (step: Step) => {
    const next = () => { setOwn(pile.slice(1)); setSteps([...steps, step]); setLeaving(null) }
    if (reducedMotion || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return next()
    setLeaving(step.fate)
    timer.current = window.setTimeout(next, 150)
  }
  const run = async (task: (asset: AssetDTO) => Promise<void>) => {
    if (locked || readOnly || !current) return
    setBusy(true)
    try {
      await task(current)
      onMutated()
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    } finally { setBusy(false) }
  }
  const write = (patch: Parameters<typeof patchAsset>[1]) => run(async (asset) => { setOwn([await patchAsset(asset.id, patch, asset.etag), ...pile.slice(1)]) })

  return {
    current, locked, leaving, left: pile.length, total: steps.length + pile.length, canUndo: steps.length > 0,
    waiting: !own && more.isPending,
    count: (fate: Fate) => steps.filter((step) => step.fate === fate).length,
    keep: () => run(async (asset) => { await patchAsset(asset.id, { stage: 'curated' }, asset.etag); leave({ asset, fate: 'kept' }) }),
    file: (folderId: string) => run(async (asset) => { await addCollectionItem(folderId, asset.id); leave({ asset, fate: 'filed', folderId }) }),
    trash: () => run(async (asset) => { await deleteAsset(asset.id, asset.etag); leave({ asset, fate: 'trashed' }) }),
    skip: () => { if (current && !locked) leave({ asset: current, fate: 'skipped' }) },
    rate: (rating: number) => write({ rating }),
    tag: (add: readonly string[], drop: readonly string[] = []) => {
      const have = (current?.tags ?? []).map(formatTagLabel)
      return write({ tags: [...new Set([...have, ...add])].filter((tag) => !drop.includes(tag)) })
    },
    undo: async () => {
      const step = steps.at(-1)
      if (locked || !step) return
      setBusy(true)
      try {
        // Its version on the server moved on, so what is put back must not carry the old one.
        let back: AssetDTO = { ...step.asset, etag: undefined }
        if (step.fate === 'kept') back = { ...back, ...(await patchAsset(step.asset.id, { stage: step.asset.stage })) }
        else if (step.fate === 'filed') await removeCollectionItem(step.folderId!, step.asset.id)
        else if (step.fate === 'trashed') await restoreTrash({ asset_ids: [step.asset.id] })
        setSteps(steps.slice(0, -1))
        setOwn([step.fate === 'skipped' ? step.asset : back, ...pile])
        onMutated()
      } catch (err) {
        pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
      } finally { setBusy(false) }
    },
  }
}
