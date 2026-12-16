import { useMutation, useQueryClient } from '@tanstack/react-query'
import { triggerDistill } from '../../api/endpoints/playbook'
import {
  autoFixPrototypeScreen,
  createPrototypeAnnotation,
  createPrototypeScreen,
  critiquePrototypeScreen,
  deletePrototypeAnnotation,
  editPrototypeScreen,
  generateScreenVariants,
  promoteScreenVariant,
  prototypeQueryKeys,
  reportScreenObservation,
  restorePrototypeRevision,
  syncPrototypeToCanvas,
  updatePrototype,
  updatePrototypeScreen,
  type ScreenObservationDTO,
} from '../../api/endpoints/prototypes'
import type { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'
import { useUIStore } from '../../state/ui'

interface UsePrototypeWorkbenchActionsArgs {
  id: string
  activeScreenId?: string
  device: 'desktop' | 'tablet' | 'mobile'
  locale: 'zh-CN' | 'en'
  tweaksState: Record<string, unknown>
  t: ReturnType<typeof useProtoPlaybookT>
  setActiveScreenId: (screenId: string) => void
}

export function usePrototypeWorkbenchActions({
  id,
  activeScreenId,
  device,
  locale,
  tweaksState,
  t,
  setActiveScreenId,
}: UsePrototypeWorkbenchActionsArgs) {
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)

  const refreshProto = () => {
    void qc.invalidateQueries({ queryKey: prototypeQueryKeys.prototype(id) })
    if (activeScreenId) {
      void qc.invalidateQueries({ queryKey: prototypeQueryKeys.annotations(id, activeScreenId) })
      void qc.invalidateQueries({ queryKey: prototypeQueryKeys.revisions(id, activeScreenId) })
      void qc.invalidateQueries({ queryKey: prototypeQueryKeys.observation(id, activeScreenId) })
    }
  }

  const dsSwitchMut = useMutation({
    mutationFn: (nextDsId: string) => updatePrototype(id, { design_system_id: nextDsId }),
    onSuccess: () => refreshProto(),
  })

  const addScreenMut = useMutation({
    mutationFn: (title: string) => createPrototypeScreen(id, { title, device_type: device }),
    onSuccess: (created) => {
      refreshProto()
      setActiveScreenId(created.id)
    },
  })

  const editMut = useMutation({
    mutationFn: (vars: { prompt: string; applyQueuedPins: boolean }) =>
      editPrototypeScreen(id, activeScreenId!, {
        prompt: vars.prompt,
        apply_queued_pins: vars.applyQueuedPins,
        locale,
      }),
    onSuccess: (res) => {
      refreshProto()
      pushToast({
        tone: 'success',
        title:
          res.resolved_annotations > 0
            ? `${res.screen.title} · ${res.resolved_annotations} pins resolved`
            : `${res.screen.title} · v${res.screen.revision}`,
      })
    },
  })

  const variantsMut = useMutation({
    mutationFn: (range: 'refine' | 'explore' | 'reimagine') =>
      generateScreenVariants(id, activeScreenId!, { creative_range: range, count: 2 }),
    onSuccess: (res) => {
      refreshProto()
      if (res.items[0]) setActiveScreenId(res.items[0].id)
      pushToast({ tone: 'success', title: `+${res.total} variants generated` })
    },
  })

  const promoteMut = useMutation({
    mutationFn: (variantId: string) => promoteScreenVariant(id, variantId),
    onSuccess: (parent) => {
      refreshProto()
      setActiveScreenId(parent.id)
      pushToast({ tone: 'success', title: `${parent.title} updated` })
    },
  })

  const critiqueMut = useMutation({
    mutationFn: () => critiquePrototypeScreen(id, activeScreenId!),
    onSuccess: (report) => {
      refreshProto()
      pushToast({ tone: 'info', title: `${t('proto.critiqueScore')}: ${report.composite.toFixed(1)}/10` })
    },
  })

  const observeMut = useMutation({
    mutationFn: (obs: ScreenObservationDTO) => reportScreenObservation(id, activeScreenId!, obs),
    onSuccess: (report) => {
      if (activeScreenId) {
        qc.setQueryData(prototypeQueryKeys.observation(id, activeScreenId), report)
      }
      void qc.invalidateQueries({ queryKey: prototypeQueryKeys.prototype(id) })
    },
  })

  const autoFixMut = useMutation({
    mutationFn: (resolveQueuedPins: boolean) =>
      autoFixPrototypeScreen(id, activeScreenId!, { resolve_queued_pins: resolveQueuedPins }),
    onSuccess: (res) => {
      refreshProto()
      const delta = `${res.before_score.toFixed(1)} → ${res.after_score.toFixed(1)}`
      pushToast({
        tone: res.applied_fixes.length > 0 ? 'success' : 'info',
        title:
          res.applied_fixes.length > 0
            ? locale === 'zh-CN'
              ? `已自动修复 ${res.applied_fixes.length} 项 (${delta})`
              : `Auto-fixed ${res.applied_fixes.length} issue(s) (${delta})`
            : locale === 'zh-CN'
              ? '未发现可自动修复项'
              : 'No deterministic issues to auto-fix',
      })
    },
  })

  const restoreRevMut = useMutation({
    mutationFn: (vars: { revisionId: string; revisionNo: number }) =>
      restorePrototypeRevision(id, activeScreenId!, {
        revision_id: vars.revisionId,
        revision_no: vars.revisionNo,
      }),
    onSuccess: (res) => {
      refreshProto()
      pushToast({
        tone: 'success',
        title:
          locale === 'zh-CN'
            ? `已恢复版本（现为 v${res.revision.revision_no}）`
            : `Restored revision (now v${res.revision.revision_no})`,
      })
    },
  })

  const createPinMut = useMutation({
    mutationFn: (pin: { selector: string; element_label: string; x_pct: number; y_pct: number; body: string }) =>
      createPrototypeAnnotation(id, { ...pin, screen_id: activeScreenId!, status: 'queued' }),
    onSuccess: () => {
      refreshProto()
      pushToast({ tone: 'success', title: locale === 'zh-CN' ? '已加入待修队列' : 'Pin queued' })
    },
  })

  const deletePinMut = useMutation({
    mutationFn: (annId: string) => deletePrototypeAnnotation(id, annId),
    onSuccess: () => refreshProto(),
  })

  const saveHtmlMut = useMutation({
    mutationFn: (html: string) => updatePrototypeScreen(id, activeScreenId!, { html }),
    onSuccess: () => {
      refreshProto()
      pushToast({ tone: 'success', title: t('proto.saveHtml') })
    },
  })

  const saveTweaksMut = useMutation({
    mutationFn: () => updatePrototype(id, { tweaks_state: tweaksState }),
    onSuccess: () => {
      refreshProto()
      pushToast({ tone: 'success', title: t('proto.saveTweaks') })
    },
  })

  const syncCanvasMut = useMutation({
    mutationFn: () => syncPrototypeToCanvas(id),
    onSuccess: (res) => {
      pushToast({ tone: 'success', title: t('proto.syncedCanvas', { count: res.created_nodes }) })
    },
  })

  const distillMut = useMutation({
    mutationFn: () => triggerDistill({ prototype_id: id, screen_id: activeScreenId, locale }),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ['playbook-inbox'] })
      pushToast({ tone: 'success', title: t('proto.distilledToast', { count: res.total }) })
    },
  })

  return {
    dsSwitchMut,
    addScreenMut,
    editMut,
    variantsMut,
    promoteMut,
    critiqueMut,
    observeMut,
    autoFixMut,
    restoreRevMut,
    createPinMut,
    deletePinMut,
    saveHtmlMut,
    saveTweaksMut,
    syncCanvasMut,
    distillMut,
  }
}
