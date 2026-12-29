import { useMutation, useQueryClient } from '@tanstack/react-query'
import { triggerDistill } from '../../api/endpoints/playbook'
import {
  autoFixPrototypeScreen, createPrototypeAnnotation, deletePrototypeAnnotation, editPrototypeScreen, prototypeQueryKeys, reportScreenObservation, restorePrototypeRevision, syncPrototypeToCanvas, updatePrototype, updatePrototypeScreen,
  type ScreenObservationDTO,
} from '../../api/endpoints/prototypes'
import { formatActionError } from '../../api/errorMessage'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'
import { useUIStore } from '../../state/ui'
import type { NewNote } from './SandboxedPreviewStage'

/** Everything the bench asks of the daemon. What one sees happen is not announced as well; what happens elsewhere is, and what fails. */
export function useBenchActions(id: string, screenId: string, zh: boolean) {
  const qc = useQueryClient()
  const t = useProtoPlaybookT()
  const locale = zh ? 'zh-CN' : 'en'
  const say = useUIStore((s) => s.pushToast)
  const onError = (err: unknown) => say({ tone: 'error', ...formatActionError(err, zh ? '没有成功，请再试一次。' : 'That did not work. Try again.') })
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: prototypeQueryKeys.prototype(id) })
    void qc.invalidateQueries({ queryKey: prototypeQueryKeys.annotations(id, screenId) })
    void qc.invalidateQueries({ queryKey: prototypeQueryKeys.revisions(id, screenId) })
  }

  const edit = useMutation({
    mutationFn: (vars: { prompt: string; withNotes: boolean }) => editPrototypeScreen(id, screenId, { prompt: vars.prompt, apply_queued_pins: vars.withNotes, locale }),
    onSuccess: refresh, onError,
  })
  /** Puts a source in the place of the one there is. `why` becomes the name of the version. */
  const rewrite = useMutation({
    mutationFn: (vars: { html: string; why: string }) => editPrototypeScreen(id, screenId, { html: vars.html, prompt: vars.why, locale }),
    onSuccess: refresh, onError,
  })
  // Notes are left alone here: mending what the check found does not answer what somebody wrote.
  const mend = useMutation({
    mutationFn: () => autoFixPrototypeScreen(id, screenId, { resolve_queued_pins: false }),
    onSuccess: (res) => { refresh(); if (!res.applied_fixes.length) say({ tone: 'info', title: zh ? '没有能自动改的地方' : 'Nothing could be mended by itself' }) },
    onError,
  })
  const save = useMutation({ mutationFn: (html: string) => updatePrototypeScreen(id, screenId, { html }), onSuccess: refresh, onError })
  const restore = useMutation({ mutationFn: (version: { id: string; revision_no: number }) => restorePrototypeRevision(id, screenId, { revision_id: version.id, revision_no: version.revision_no }), onSuccess: refresh, onError })
  const note = useMutation({ mutationFn: (made: NewNote) => createPrototypeAnnotation(id, { ...made, screen_id: screenId, status: 'queued' }), onSuccess: refresh, onError })
  const dropNote = useMutation({ mutationFn: (noteId: string) => deletePrototypeAnnotation(id, noteId), onSuccess: refresh, onError })
  const system = useMutation({ mutationFn: (systemId: string) => updatePrototype(id, { design_system_id: systemId }), onSuccess: refresh, onError })
  const tweaks = useMutation({ mutationFn: (values: Record<string, unknown>) => updatePrototype(id, { tweaks_state: values }), onSuccess: () => qc.invalidateQueries({ queryKey: prototypeQueryKeys.prototype(id) }), onError })
  const canvas = useMutation({ mutationFn: () => syncPrototypeToCanvas(id), onSuccess: (res) => say({ tone: 'success', title: res.created_nodes ? t('proto.syncedCanvas', { count: res.created_nodes }) : zh ? '这些界面已经在画布上了' : 'These screens are on the canvas already' }), onError })
  const keep = useMutation({
    mutationFn: () => triggerDistill({ prototype_id: id, screen_id: screenId, locale }),
    onSuccess: (res) => { void qc.invalidateQueries({ queryKey: ['playbook-inbox'] }); say({ tone: 'success', title: t('proto.distilledToast', { count: res.total }) }) },
    onError,
  })
  // Looked at and not asked for, so nobody hears of it when it fails.
  const report = useMutation({
    mutationFn: (seen: ScreenObservationDTO) => reportScreenObservation(id, screenId, seen),
    onSuccess: (told) => { qc.setQueryData(prototypeQueryKeys.observation(id, screenId), told); void qc.invalidateQueries({ queryKey: prototypeQueryKeys.prototype(id) }) },
  })

  const busy = edit.isPending || rewrite.isPending || mend.isPending || restore.isPending || save.isPending
  return { edit, rewrite, mend, save, restore, note, dropNote, system, tweaks, canvas, keep, report, busy }
}
