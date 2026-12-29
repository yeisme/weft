import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowUpToLine, GitBranch, Pencil, Shuffle, SlidersHorizontal, Sparkles, Trash2 } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import {
  createPrototypeScreen, deletePrototypeScreen, generateScreenVariants, promoteScreenVariant, prototypeQueryKeys, updatePrototypeScreen, type PrototypeScreenDTO,
} from '../../api/endpoints/prototypes'
import { formatActionError } from '../../api/errorMessage'
import type { ContextMenuItem } from '../../components/ui/ContextMenu'
import { useI18nStore } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { benchUrl, useBenchSheets } from './screens'

export type VersionRange = 'refine' | 'explore' | 'reimagine'

/** How far a new version may go from the screen it is made of. Without a model they all come out the same, so only the middle one is offered. */
export const VERSION_RANGES = [
  { id: 'refine', Icon: SlidersHorizontal, zh: '稍微调一调', en: 'Small changes' },
  { id: 'explore', Icon: Shuffle, zh: '换一种排法', en: 'Another layout' },
  { id: 'reimagine', Icon: Sparkles, zh: '从头再想', en: 'Start over' },
] as const

/** What can be done with the screens of a prototype, the same in the side bar and on the page. */
export function useScreenActions(prototypeId: string) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const open = (screenId?: string) => navigate(benchUrl(prototypeId, screenId), { replace: true })
  const settle = () => {
    void qc.invalidateQueries({ queryKey: prototypeQueryKeys.prototype(prototypeId) })
    void qc.invalidateQueries({ queryKey: ['prototypes'] })
  }
  const onError = (err: unknown) => useUIStore.getState().pushToast({ tone: 'error', ...formatActionError(err, zh ? '没有成功，请再试一次。' : 'That did not work. Try again.') })

  const add = useMutation({
    mutationFn: (vars: { title: string; device?: string }) => createPrototypeScreen(prototypeId, { title: vars.title, device_type: vars.device }),
    onSuccess: async (made) => { await qc.invalidateQueries({ queryKey: prototypeQueryKeys.prototype(prototypeId) }); settle(); open(made.id) },
    onError,
  })
  const rename = useMutation({
    mutationFn: (vars: { id: string; title: string }) => updatePrototypeScreen(prototypeId, vars.id, { title: vars.title }),
    onSuccess: settle, onError,
  })
  const vary = useMutation({
    mutationFn: (vars: { id: string; range: VersionRange }) => generateScreenVariants(prototypeId, vars.id, { creative_range: vars.range, count: 2 }),
    onSuccess: async (res) => { await qc.invalidateQueries({ queryKey: prototypeQueryKeys.prototype(prototypeId) }); settle(); if (res.items[0]) open(res.items[0].id) },
    onError,
  })
  const use = useMutation({
    mutationFn: (versionId: string) => promoteScreenVariant(prototypeId, versionId),
    onSuccess: (parent) => { settle(); open(parent.id) },
    onError,
  })
  const remove = useMutation({
    mutationFn: (screen: PrototypeScreenDTO) => deletePrototypeScreen(prototypeId, screen.id),
    onSuccess: (_, screen) => { settle(); open(screen.parent_screen_id || undefined) },
    onError,
  })

  /** `only` is the last screen there is, and that one stays. */
  const menuOf = (screen: PrototypeScreenDTO, only: boolean): ContextMenuItem[] => [
    ...(screen.parent_screen_id
      ? [{ id: 'use', label: zh ? '用这一版' : 'Use this version', icon: <ArrowUpToLine size={16} />, onSelect: () => use.mutate(screen.id) }]
      : [{ id: 'vary', label: zh ? '再做两版来比' : 'Make two versions', icon: <GitBranch size={16} />, disabled: vary.isPending, onSelect: () => vary.mutate({ id: screen.id, range: 'explore' as const }) }]),
    { id: 'rename', label: zh ? '改名' : 'Rename', icon: <Pencil size={16} />, onSelect: () => useBenchSheets.setState({ naming: screen }) },
    ...(only ? [] : [{ id: 'line', divider: true }, { id: 'delete', label: zh ? '删除' : 'Delete', icon: <Trash2 size={16} />, danger: true, onSelect: () => useBenchSheets.setState({ deleting: screen }) }]),
  ]

  return { open, add, rename, vary, use, remove, menuOf }
}
