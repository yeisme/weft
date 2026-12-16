import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  BookMarked,
  FileCode2,
  FileText,
  GitBranch,
  MapPin,
  Monitor,
  Play,
  Smartphone,
  Square,
  Tablet,
} from 'lucide-react'
import { triggerDistill } from '../../api/endpoints/playbook'
import {
  autoFixPrototypeScreen,
  createPrototypeAnnotation,
  createPrototypeScreen,
  critiquePrototypeScreen,
  deletePrototypeAnnotation,
  editPrototypeScreen,
  generateScreenVariants,
  getPrototype,
  getScreenObservation,
  getScreenRevisionDiff,
  listDesignSystems,
  listPrototypeAnnotations,
  listScreenRevisions,
  promoteScreenVariant,
  prototypeQueryKeys,
  reportScreenObservation,
  restorePrototypeRevision,
  syncPrototypeToCanvas,
  updatePrototype,
  updatePrototypeScreen,
  type CritiqueIssueDTO,
  type ScreenObservationDTO,
  type TweakFieldDTO,
} from '../../api/endpoints/prototypes'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'
import { useUIStore } from '../../state/ui'
import { HandoffExportModal } from './HandoffExportModal'
import { PrototypeInspectorTabs } from './PrototypeInspectorTabs'
import {
  SandboxedPreviewStage,
  type HighlightSelectorEvent,
  type LiveTweakEvent,
} from './SandboxedPreviewStage'
import { ScreenTreeRail } from './ScreenTreeRail'

export function PrototypeWorkbenchPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const t = useProtoPlaybookT()
  const locale = useI18nStore((s) => s.locale)
  const pushToast = useUIStore((s) => s.pushToast)
  const setActivePrototypeContext = useUIStore((s) => s.setActivePrototypeContext)
  const qc = useQueryClient()

  const { data: proto, isLoading } = useQuery({
    queryKey: prototypeQueryKeys.prototype(id),
    queryFn: ({ signal }) => getPrototype(id, signal),
    enabled: Boolean(id),
  })
  const { data: dsRes } = useQuery({
    queryKey: prototypeQueryKeys.designSystems,
    queryFn: ({ signal }) => listDesignSystems(signal),
  })

  const screens = useMemo(() => proto?.screens ?? [], [proto?.screens])
  const designSystems = dsRes?.items ?? []

  const [activeScreenId, setActiveScreenId] = useState('')
  const [device, setDevice] = useState<'desktop' | 'tablet' | 'mobile'>('desktop')
  const [previewState, setPreviewState] = useState<'default' | 'loading' | 'empty' | 'error'>('default')
  const [activeDsId, setActiveDsId] = useState('')
  const [pinMode, setPinMode] = useState(false)
  const [playMode, setPlayMode] = useState(false)
  const [handoffOpen, setHandoffOpen] = useState(false)
  const [tweaksState, setTweaksState] = useState<Record<string, unknown>>({})
  const [liveTweak, setLiveTweak] = useState<LiveTweakEvent | null>(null)
  const [highlightSelector, setHighlightSelector] = useState<HighlightSelectorEvent | null>(null)

  const activeScreen = screens.find((s) => s.id === activeScreenId) ?? screens[0] ?? null
  const activeDs =
    designSystems.find((d) => d.id === (activeDsId || proto?.design_system_id)) ?? designSystems[0]

  useEffect(() => {
    if (!proto) return
    const timer = window.setTimeout(() => {
      if (proto.device_type === 'mobile' || proto.device_type === 'tablet' || proto.device_type === 'desktop') {
      setDevice(proto.device_type)
      }
      if (proto.design_system_id) setActiveDsId(proto.design_system_id)
      setTweaksState(proto.tweaks_state ?? {})
      if (screens.length > 0 && !screens.some((s) => s.id === activeScreenId)) {
        setActiveScreenId(proto.entry_screen_id || screens[0].id)
      }
    }, 0)
    return () => window.clearTimeout(timer)
  }, [proto, screens, activeScreenId])

  const { data: annRes } = useQuery({
    queryKey: prototypeQueryKeys.annotations(id, activeScreen?.id ?? ''),
    queryFn: ({ signal }) => listPrototypeAnnotations(id, activeScreen?.id, signal),
    enabled: Boolean(id && activeScreen?.id),
  })

  const { data: revRes } = useQuery({
    queryKey: prototypeQueryKeys.revisions(id, activeScreen?.id ?? ''),
    queryFn: ({ signal }) => listScreenRevisions(id, activeScreen!.id, signal),
    enabled: Boolean(id && activeScreen?.id),
  })

  const { data: obsRes } = useQuery({
    queryKey: prototypeQueryKeys.observation(id, activeScreen?.id ?? ''),
    queryFn: ({ signal }) => getScreenObservation(id, activeScreen!.id, signal),
    enabled: Boolean(id && activeScreen?.id),
  })

  useEffect(() => {
    if (!proto || !activeScreen) return
    setActivePrototypeContext({
      prototypeId: proto.id,
      prototypeTitle: proto.title,
      screenId: activeScreen.id,
      screenTitle: activeScreen.title,
      screenSlug: activeScreen.slug,
      device,
    })
  }, [proto, activeScreen, device, setActivePrototypeContext])

  useEffect(() => {
    return () => setActivePrototypeContext(null)
  }, [setActivePrototypeContext])

  const refreshProto = () => {
    void qc.invalidateQueries({ queryKey: prototypeQueryKeys.prototype(id) })
    if (activeScreen?.id) {
      void qc.invalidateQueries({ queryKey: prototypeQueryKeys.annotations(id, activeScreen.id) })
      void qc.invalidateQueries({ queryKey: prototypeQueryKeys.revisions(id, activeScreen.id) })
      void qc.invalidateQueries({ queryKey: prototypeQueryKeys.observation(id, activeScreen.id) })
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
      editPrototypeScreen(id, activeScreen!.id, {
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
      generateScreenVariants(id, activeScreen!.id, { creative_range: range, count: 2 }),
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
    mutationFn: () => critiquePrototypeScreen(id, activeScreen!.id),
    onSuccess: (report) => {
      refreshProto()
      pushToast({ tone: 'info', title: `${t('proto.critiqueScore')}: ${report.composite.toFixed(1)}/10` })
    },
  })

  const observeMut = useMutation({
    mutationFn: (obs: ScreenObservationDTO) => reportScreenObservation(id, activeScreen!.id, obs),
    onSuccess: (report) => {
      if (activeScreen?.id) {
        qc.setQueryData(prototypeQueryKeys.observation(id, activeScreen.id), report)
      }
      void qc.invalidateQueries({ queryKey: prototypeQueryKeys.prototype(id) })
    },
  })

  const autoFixMut = useMutation({
    mutationFn: (resolveQueuedPins: boolean) =>
      autoFixPrototypeScreen(id, activeScreen!.id, { resolve_queued_pins: resolveQueuedPins }),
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
      restorePrototypeRevision(id, activeScreen!.id, {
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
      createPrototypeAnnotation(id, { ...pin, screen_id: activeScreen!.id, status: 'queued' }),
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
    mutationFn: (html: string) => updatePrototypeScreen(id, activeScreen!.id, { html }),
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
    mutationFn: () => triggerDistill({ prototype_id: id, screen_id: activeScreen?.id, locale }),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ['playbook-inbox'] })
      pushToast({ tone: 'success', title: t('proto.distilledToast', { count: res.total }) })
    },
  })

  const handleTweakChange = (field: TweakFieldDTO, rawValue: unknown) => {
    setTweaksState((prev) => ({ ...prev, [field.key]: rawValue }))
    const formatted = field.unit ? `${rawValue}${field.unit}` : rawValue
    setLiveTweak((prev) => ({
      key: field.key,
      value: formatted,
      cssVar: field.css_var,
      seq: (prev?.seq ?? 0) + 1,
    }))
  }

  const handleNavigateSlug = (slug: string) => {
    const target = screens.find((s) => s.slug === slug || s.id === slug)
    if (target) setActiveScreenId(target.id)
  }

  const handleHighlightSelector = (selector: string) => {
    setHighlightSelector((prev) => ({ selector, seq: (prev?.seq ?? 0) + 1 }))
  }

  const handleAskAgentFixIssue = (issue: CritiqueIssueDTO) => {
    if (!activeScreen) return
    const targetLoc = issue.selector ? ` (${issue.selector})` : ''
    const fixHint = issue.suggestion ? ` Suggestion: ${issue.suggestion}` : ''
    const promptText =
      locale === 'zh-CN'
        ? `修复页面「${activeScreen.title}」中的 [${issue.axis}] 问题${targetLoc}：${issue.message}${issue.suggestion ? `。建议：${issue.suggestion}` : ''}`
        : `Fix the [${issue.axis}] issue on screen "${activeScreen.title}"${targetLoc}: ${issue.message}.${fixHint}`
    useUIStore.setState((s) => ({
      floatingComposerOpen: true,
      agentContextPrompt: promptText,
      agentFocusNonce: s.agentFocusNonce + 1,
    }))
  }

  if (isLoading || !proto) {
    return (
      <div className="flex h-full items-center justify-center bg-[var(--bg-canvas)] text-xs text-[var(--ink-3)]">
        Loading prototype workbench…
      </div>
    )
  }

  const anyBusy =
    editMut.isPending ||
    variantsMut.isPending ||
    critiqueMut.isPending ||
    autoFixMut.isPending ||
    restoreRevMut.isPending ||
    saveHtmlMut.isPending

  return (
    <div
      data-testid="prototype-workbench"
      className="flex h-full min-h-0 flex-col bg-[var(--bg-canvas)] text-[var(--ink)]"
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--bg-surface)] px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <Button size="xs" variant="ghost" onClick={() => navigate('/prototypes')}>
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t('proto.backToList')}</span>
          </Button>
          <span className="truncate text-xs font-semibold text-[var(--ink)]">{proto.title}</span>
          {proto.project_id && (
            <button
              type="button"
              data-testid="proto-source-project-link"
              onClick={() => navigate(`/build/${encodeURIComponent(proto.project_id!)}`)}
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-well)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--signal)] cursor-pointer"
            >
              <FileText className="h-2.5 w-2.5" />
              <span>{locale === 'zh-CN' ? '源文档' : 'Source Doc'}</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SegmentedPill
            size="xs"
            value={device}
            onChange={setDevice}
            options={[
              { value: 'desktop', label: t('proto.deviceDesktop'), icon: <Monitor className="h-3 w-3" /> },
              { value: 'tablet', label: t('proto.deviceTablet'), icon: <Tablet className="h-3 w-3" /> },
              { value: 'mobile', label: t('proto.deviceMobile'), icon: <Smartphone className="h-3 w-3" /> },
            ]}
          />

          <SegmentedPill
            size="xs"
            value={previewState}
            onChange={setPreviewState}
            options={[
              { value: 'default', label: t('proto.stateDefault') },
              { value: 'loading', label: t('proto.stateLoading') },
              { value: 'empty', label: t('proto.stateEmpty') },
              { value: 'error', label: t('proto.stateError') },
            ]}
          />

          <CustomSelect
            dataTestId="proto-workbench-ds-select"
            variant="compact"
            value={activeDs?.id ?? ''}
            onChange={(nextId) => {
              setActiveDsId(nextId)
              dsSwitchMut.mutate(nextId)
            }}
            className="w-40"
            options={designSystems.map((ds) => ({
              value: ds.id,
              label: ds.name,
              badge: ds.tokens?.color_mode,
            }))}
          />

          <Button
            size="xs"
            variant={pinMode ? 'primary' : 'secondary'}
            data-testid="proto-pin-mode-btn"
            onClick={() => {
              setPinMode((v) => !v)
              if (playMode) setPlayMode(false)
            }}
          >
            <MapPin className="h-3 w-3" />
            <span>{t('proto.pinMode')}</span>
          </Button>

          <Button
            size="xs"
            variant={playMode ? 'primary' : 'secondary'}
            data-testid="proto-play-mode-btn"
            onClick={() => {
              setPlayMode((v) => !v)
              setPinMode(false)
            }}
          >
            {playMode ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            <span>{playMode ? t('proto.exitPlay') : t('proto.playMode')}</span>
          </Button>

          <Button size="xs" variant="secondary" loading={syncCanvasMut.isPending} onClick={() => syncCanvasMut.mutate()}>
            <GitBranch className="h-3 w-3" />
            <span className="hidden lg:inline">{t('proto.syncCanvas')}</span>
          </Button>

          <Button size="xs" variant="secondary" loading={distillMut.isPending} onClick={() => distillMut.mutate()}>
            <BookMarked className="h-3 w-3" />
            <span className="hidden lg:inline">{t('proto.distill')}</span>
          </Button>

          <Button size="xs" variant="primary" data-testid="proto-handoff-btn" onClick={() => setHandoffOpen(true)}>
            <FileCode2 className="h-3 w-3" />
            <span>{t('proto.handoff')}</span>
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {!playMode && (
          <ScreenTreeRail
            screens={screens}
            activeScreenId={activeScreen?.id ?? ''}
            designSystem={activeDs}
            busy={anyBusy}
            onSelectScreen={setActiveScreenId}
            onAddScreen={(title) => addScreenMut.mutate(title)}
            onGenerateVariants={(range) => variantsMut.mutate(range)}
            onPromoteVariant={(variantId) => promoteMut.mutate(variantId)}
          />
        )}

        {activeScreen && (
          <SandboxedPreviewStage
            prototypeId={proto.id}
            screen={activeScreen}
            designSystem={activeDs}
            device={device}
            previewState={previewState}
            pinMode={pinMode}
            tweaksState={tweaksState}
            liveTweak={liveTweak}
            highlightSelector={highlightSelector}
            onNavigateSlug={handleNavigateSlug}
            onCreatePin={(pin) => createPinMut.mutate(pin)}
            onObservation={(obs) => observeMut.mutate(obs)}
          />
        )}

        {!playMode && activeScreen && (
          <PrototypeInspectorTabs
            screen={activeScreen}
            annotations={annRes?.items ?? []}
            revisions={revRes?.items ?? []}
            observation={obsRes ?? null}
            tweaksState={tweaksState}
            busy={anyBusy}
            onApplyEdit={(prompt, applyQueuedPins) => editMut.mutate({ prompt, applyQueuedPins })}
            onRunCritique={() => critiqueMut.mutate()}
            onAutoFix={(resolveQueuedPins) => autoFixMut.mutate(resolveQueuedPins)}
            onRestoreRevision={(revisionId, revisionNo) =>
              restoreRevMut.mutate({ revisionId, revisionNo })
            }
            onHighlightSelector={handleHighlightSelector}
            onAskAgentFixIssue={handleAskAgentFixIssue}
            onInspectDiff={(fromRevNo, toRevNo) =>
              getScreenRevisionDiff(proto.id, activeScreen.id, fromRevNo, toRevNo)
            }
            onTweakChange={handleTweakChange}
            onSaveTweaks={() => saveTweaksMut.mutate()}
            onDeleteAnnotation={(annId) => deletePinMut.mutate(annId)}
            onSaveHtml={(html) => saveHtmlMut.mutate(html)}
          />
        )}
      </div>

      <HandoffExportModal open={handoffOpen} prototypeId={proto.id} onClose={() => setHandoffOpen(false)} />
    </div>
  )
}
