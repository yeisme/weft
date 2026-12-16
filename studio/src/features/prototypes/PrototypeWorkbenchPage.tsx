import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  getPrototype,
  getScreenObservation,
  getScreenRevisionDiff,
  listDesignSystems,
  listPrototypeAnnotations,
  listScreenRevisions,
  prototypeQueryKeys,
  type CritiqueIssueDTO,
  type TweakFieldDTO,
} from '../../api/endpoints/prototypes'
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'
import { useUIStore } from '../../state/ui'
import { HandoffExportModal } from './HandoffExportModal'
import { PrototypeInspectorTabs } from './PrototypeInspectorTabs'
import { PrototypeWorkbenchHeader } from './PrototypeWorkbenchHeader'
import {
  SandboxedPreviewStage,
  type HighlightSelectorEvent,
  type LiveTweakEvent,
} from './SandboxedPreviewStage'
import { ScreenTreeRail } from './ScreenTreeRail'
import { usePrototypeWorkbenchActions } from './usePrototypeWorkbenchActions'

export function PrototypeWorkbenchPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const t = useProtoPlaybookT()
  const locale = useI18nStore((s) => s.locale)
  const setActivePrototypeContext = useUIStore((s) => s.setActivePrototypeContext)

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

  const {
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
  } = usePrototypeWorkbenchActions({
    id,
    activeScreenId: activeScreen?.id,
    device,
    locale,
    tweaksState,
    t,
    setActiveScreenId,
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
      <PrototypeWorkbenchHeader
        locale={locale}
        proto={proto}
        device={device}
        previewState={previewState}
        activeDs={activeDs}
        designSystems={designSystems}
        pinMode={pinMode}
        playMode={playMode}
        syncPending={syncCanvasMut.isPending}
        distillPending={distillMut.isPending}
        onBack={() => navigate('/prototypes')}
        onOpenProject={(pid) => navigate(`/build/${encodeURIComponent(pid)}`)}
        onChangeDevice={setDevice}
        onChangePreviewState={setPreviewState}
        onSwitchDesignSystem={(nextId) => {
          setActiveDsId(nextId)
          dsSwitchMut.mutate(nextId)
        }}
        onTogglePinMode={() => {
          setPinMode((v) => !v)
          if (playMode) setPlayMode(false)
        }}
        onTogglePlayMode={() => {
          setPlayMode((v) => !v)
          setPinMode(false)
        }}
        onSyncCanvas={() => syncCanvasMut.mutate()}
        onDistill={() => distillMut.mutate()}
        onOpenHandoff={() => setHandoffOpen(true)}
      />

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
