import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { BookMarked, FileCode2, FileText, GitBranch, Pencil, X } from 'lucide-react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { listProviders } from '../../api/endpoints/ai'
import {
  getPrototype, listDesignSystems, listPrototypeAnnotations, listScreenRevisions, prototypeQueryKeys, type CritiqueIssueDTO, type PrototypeDTO, type PrototypeScreenDTO, type ScreenObservationDTO,
} from '../../api/endpoints/prototypes'
import { PrototypesIcon } from '../../components/icons/places'
import { AsyncState } from '../../components/ui/AsyncState'
import { EmptyState } from '../../components/ui/EmptyState'
import { PageFrame } from '../../components/ui/PageFrame'
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { BenchPanel, type PanelTab } from './BenchPanel'
import { BenchSheets } from './BenchSheets'
import { BenchPlace, BenchTools, type BenchView } from './BenchTools'
import { ChangeTab, type PrototypeEngineInfo } from './ChangeTab'
import type { Finding } from './designLintModel'
import { DesignLintPanel } from './DesignLintPanel'
import { HandoffExportModal } from './HandoffExportModal'
import type { SourceFix } from './lintFixes'
import { NotesTab } from './NotesTab'
import { prototypeCardCopy } from './prototypeCardCopy'
import { SandboxedPreviewStage } from './SandboxedPreviewStage'
import { closeBenchSheets, screenName, screenOf, useBenchSheets } from './screens'
import { ScreenSource } from './ScreenSource'
import { ScreenVersions } from './ScreenVersions'
import { TweaksTab } from './TweaksTab'
import { useBenchActions } from './useBenchActions'
import { useBenchPanel } from './useBenchPanel'
import type { PreviewState } from './usePreviewFrame'
import { useScreenActions } from './useScreenActions'
import { isDevice, type Device } from './workbenchLayout'
import './prototypesCraft.css'
import './workbench.css'

export function PrototypeWorkbenchPage() {
  const { id = '' } = useParams()
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const query = useQuery({ queryKey: prototypeQueryKeys.prototype(id), queryFn: ({ signal }) => getPrototype(id, signal), enabled: Boolean(id) })
  const actions = useScreenActions(id)
  useEffect(() => closeBenchSheets, [id])
  const prototype = query.data
  const screen = screenOf(prototype, params.get('screen'))
  if (prototype && screen) return <Bench key={id} prototype={prototype} screen={screen} actions={actions} />
  return (
    <PageFrame testId="prototype-bench" title={prototype ? prototypeCardCopy(prototype, zh ? 'zh-CN' : 'en').title : zh ? '原型' : 'Prototype'} way={[{ id: 'all', label: zh ? '原型' : 'Prototypes', onClick: () => navigate('/prototypes') }]}>
      <AsyncState isLoading={query.isPending} error={query.isError ? query.error : undefined} onRetry={() => void query.refetch()}>
        <EmptyState icon={<PrototypesIcon size={30} />} title={zh ? '这个原型还没有界面' : 'This prototype has no screens yet'} action={{ label: zh ? '新建界面' : 'New screen', onClick: () => useBenchSheets.setState({ naming: 'new' }) }} />
      </AsyncState>
      {prototype && <BenchSheets prototype={prototype} device={prototype.device_type} actions={actions} />}
    </PageFrame>
  )
}

/** One screen as it runs in the middle, and at its side what it is changed with. The screens themselves are listed in the side bar. */
function Bench({ prototype, screen, actions }: { prototype: PrototypeDTO; screen: PrototypeScreenDTO; actions: ReturnType<typeof useScreenActions> }) {
  const { id } = prototype
  const t = useProtoPlaybookT()
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const navigate = useNavigate()
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const playing = useUIStore((s) => s.zenMode)
  const play = useUIStore((s) => s.setZenMode)
  const setContext = useUIStore((s) => s.setActivePrototypeContext)
  const title = prototypeCardCopy(prototype, zh ? 'zh-CN' : 'en').title
  const screens = prototype.screens ?? []

  const [view, setView] = useState<BenchView>('picture')
  const [tab, setTab] = useState<PanelTab>('change')
  const [looked, setLooked] = useState<Device | null>(null)
  const [state, setState] = useState<PreviewState>('default')
  const [notesOn, setNotesOn] = useState(false)
  const [handing, setHanding] = useState(false)
  const [words, setWords] = useState('')
  const [spot, setSpot] = useState<{ selector: string; seq: number } | null>(null)
  const [moved, setMoved] = useState<Record<string, unknown>>({})
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [seen, setSeen] = useState<{ of: string; is: ScreenObservationDTO } | null>(null)

  const device = looked ?? ([screen.device_type, prototype.device_type].find(isDevice) || 'desktop')
  const of = `${screen.id}:${screen.revision}`
  const nowSeen = seen?.of === of ? seen.is : null
  const tweaks = useMemo(() => ({ ...prototype.tweaks_state, ...moved }), [moved, prototype.tweaks_state])

  const systems = useQuery({ queryKey: prototypeQueryKeys.designSystems, queryFn: ({ signal }) => listDesignSystems(signal) }).data?.items ?? []
  const notes = useQuery({ queryKey: prototypeQueryKeys.annotations(id, screen.id), queryFn: ({ signal }) => listPrototypeAnnotations(id, screen.id, signal) }).data?.items ?? []
  const versions = useQuery({ queryKey: prototypeQueryKeys.revisions(id, screen.id), queryFn: ({ signal }) => listScreenRevisions(id, screen.id, signal) }).data?.items ?? []
  const engine = useEngine(zh)
  const act = useBenchActions(id, screen.id, zh)
  const { measureRef, width, layout, held, hold, resize, hide, toggle } = useBenchPanel(playing)
  const systemId = (act.system.isPending && act.system.variables) || prototype.design_system_id || systems[0]?.id || ''
  const system = systems.find((ds) => ds.id === systemId) ?? systems[0]
  const waiting = notes.filter((note) => note.status !== 'resolved').length
  const { narrow, panel } = layout
  const working = act.busy || actions.vary.isPending || actions.use.isPending

  // The Agent hears what is being looked at.
  useEffect(() => {
    setContext({ prototypeId: id, prototypeTitle: title, screenId: screen.id, screenTitle: screen.title, screenSlug: screen.slug, device })
  }, [device, id, screen.id, screen.slug, screen.title, setContext, title])
  useEffect(() => () => { setContext(null); play(false) }, [play, setContext])
  useEffect(() => {
    if (!playing && !notesOn) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) { play(false); setNotesOn(false) } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [notesOn, play, playing])

  const onSeen = (is: ScreenObservationDTO) => { setSeen({ of, is }); if (!readOnly) act.report.mutate(is) }
  const onNavigate = (slug: string) => { const there = screens.find((s) => s.slug === slug || s.id === slug); if (there) actions.open(there.id) }
  const onPoint = (selector: string) => {
    setView('picture')
    setSpot((was) => ({ selector, seq: (was?.seq ?? 0) + 1 }))
    if (narrow) hide()
  }
  const writeNotes = (on: boolean) => {
    setNotesOn(on)
    if (!on) return
    setView('picture')
    setTab('notes')
    if (narrow) hide()
  }
  const apply = async (prompt: string, withNotes: boolean) => { try { await act.edit.mutateAsync({ prompt, withNotes }); return true } catch { return false } }
  const askAgent = (issue: CritiqueIssueDTO) => {
    const at = issue.selector ? ` (${issue.selector})` : ''
    useUIStore.getState().writeToAgent(zh
      ? `修改界面「${screen.title}」里的问题${at}：${issue.message}${issue.suggestion ? `。建议：${issue.suggestion}` : ''}`
      : `Fix this on the screen "${screen.title}"${at}: ${issue.message}.${issue.suggestion ? ` Suggestion: ${issue.suggestion}` : ''}`)
  }
  const keepDraft = (html: string | undefined) => setDrafts((was) => {
    const next = { ...was }
    if (html === undefined) delete next[of]
    else next[of] = html
    return next
  })
  const mend = (finding: Finding, fix: SourceFix) => act.rewrite.mutate({ html: fix.html, why: zh ? `改好：${finding.title}` : `Mended: ${finding.title}` })
  const connect = () => navigate('/settings/models')

  return (
    <PageFrame testId="prototype-bench" noPadding scrollBody={false} bottomClearance={false} title={playing ? undefined : title} words={title} way={[{ id: 'all', label: t('proto.title'), onClick: () => navigate('/prototypes') }]} menuLabel={title}
      menu={[
        ...(narrow ? [{ id: 'hand', label: t('proto.handoff'), icon: <FileCode2 size={16} />, onSelect: () => setHanding(true) }] : []),
        ...(readOnly ? [] : [{ id: 'rename', label: zh ? '改名' : 'Rename', icon: <Pencil size={16} />, onSelect: () => useBenchSheets.setState({ naming: 'prototype' as const }) }]),
        ...(prototype.project_id ? [{ id: 'document', label: zh ? '打开它的文档' : 'Open its document', icon: <FileText size={16} />, onSelect: () => navigate(`/build/${encodeURIComponent(prototype.project_id!)}`) }] : []),
        ...(readOnly ? [] : [
          { id: 'canvas', label: t('proto.syncCanvas'), icon: <GitBranch size={16} />, disabled: act.canvas.isPending, onSelect: () => act.canvas.mutate() },
          { id: 'keep', label: t('proto.distill'), icon: <BookMarked size={16} />, disabled: act.keep.isPending, onSelect: () => act.keep.mutate() },
        ]),
      ]}
      main={playing || narrow ? undefined : { label: t('proto.handoff'), icon: <FileCode2 className="h-4 w-4" />, onClick: () => setHanding(true), testId: 'proto-handoff-btn' }}
      toolbar={!playing && <BenchPlace screens={screens} screen={screen} view={view} versions={versions.length} unsaved={drafts[of] !== undefined} readOnly={readOnly} menuOf={actions.menuOf} onOpen={actions.open} onView={setView} />}
      actions={!playing && <BenchTools roomy={width >= (zh ? 960 : 1080)} narrow={narrow} picture={view === 'picture'} device={device} state={state} size={nowSeen ? `${nowSeen.viewport_width} × ${nowSeen.viewport_height}` : undefined} notes={notesOn} panel={panel !== 'away'} readOnly={readOnly}
        onDevice={setLooked} onState={setState} onNotes={() => writeNotes(!notesOn)} onPlay={() => { setView('picture'); setNotesOn(false); play(true) }} onPanel={toggle} />}>
      <div ref={measureRef} data-testid="prototype-workbench" data-layout={narrow ? 'narrow' : 'wide'} className="weft-bench">
        <div className="weft-bench-main">
          {view === 'picture' && <SandboxedPreviewStage key={screen.id} prototypeId={id} screen={screen} designSystem={system} device={device} previewState={state} notes={notesOn} playing={playing} tweaks={tweaks} spot={spot} dragging={held} onNavigateSlug={onNavigate} onCreateNote={(note) => act.note.mutate(note)} onSeen={onSeen} />}
          {view === 'source' && <ScreenSource key={of} screen={screen} draft={drafts[of]} readOnly={readOnly} saving={act.save.isPending} onSave={(html) => act.save.mutate(html, { onSuccess: () => keepDraft(undefined) })} onDraft={keepDraft} />}
          {view === 'versions' && <ScreenVersions key={screen.id} prototypeId={id} screen={screen} versions={versions} readOnly={readOnly} busy={act.busy} onRestore={(version) => act.restore.mutate(version)} />}
          {playing && <button type="button" className="weft-tool weft-stage-leave" data-testid="proto-leave-play" onClick={() => play(false)}><X size={15} /><span>{t('proto.exitPlay')}</span></button>}
        </div>
        {panel !== 'away' && (
          <BenchPanel layout={layout} held={held} onHold={hold} onResize={resize} onHide={hide} tab={tab} onTab={setTab} tweaks={screen.tweaks_schema?.length ?? 0} notes={waiting}>
            {tab === 'change' && (readOnly ? <p className="weft-part-none">{zh ? '现在只能看，不能改。' : 'This can only be looked at just now.'}</p>
              : <ChangeTab screen={screen} engine={engine} busy={working} waiting={waiting} words={words} onWords={setWords} onApply={apply} onVary={(range) => actions.vary.mutate({ id: screen.id, range })} onUseVersion={() => actions.use.mutate(screen.id)} onConnect={connect} />)}
            {tab === 'check' && <DesignLintPanel key={screen.id} prototypeId={id} screen={screen} system={system} seen={nowSeen} busy={act.rewrite.isPending || act.mend.isPending} onPoint={onPoint} onFix={readOnly ? undefined : mend} onMendAll={readOnly ? undefined : () => act.mend.mutate()} onAskAgent={(finding) => askAgent(finding.told)} />}
            {tab === 'tweak' && <TweaksTab fields={screen.tweaks_schema ?? []} values={tweaks} systems={systems} systemId={systemId} readOnly={readOnly} saving={act.tweaks.isPending} changed={Object.entries(moved).some(([key, value]) => value !== prototype.tweaks_state?.[key])}
              onSystem={(next) => act.system.mutate(next)} onTweak={(key, value) => setMoved((was) => ({ ...was, [key]: value }))} onUndo={() => setMoved({})} onSave={() => act.tweaks.mutate(tweaks, { onSuccess: () => setMoved({}) })} />}
            {tab === 'notes' && <NotesTab notes={notes} writing={notesOn} busy={act.edit.isPending} readOnly={readOnly} onWrite={writeNotes} onPoint={onPoint} onDelete={(note) => act.dropNote.mutate(note)} onApply={() => void apply(zh ? '按批注修改' : 'Resolve queued element pins', true)} />}
          </BenchPanel>
        )}
      </div>
      <BenchSheets prototype={prototype} device={device} actions={actions} />
      <HandoffExportModal open={handing} prototypeId={id} title={title} screenSlug={screen.slug} screenName={screenName(screen, zh)} onClose={() => setHanding(false)} />
    </PageFrame>
  )
}

/** Who makes the changes: the model that is set up, or the few rules that work without one. */
function useEngine(zh: boolean): PrototypeEngineInfo {
  const providers = useQuery({ queryKey: queryKeys.providers, queryFn: ({ signal }) => listProviders(signal), staleTime: 30_000, retry: false }).data?.items ?? []
  const usable = providers.filter((p) => p.enabled !== false && (p.has_api_key || p.kind === 'openai_compatible'))
  const active = usable.find((p) => p.is_default) ?? usable[0]
  return active ? { isLive: true, label: active.default_model || active.name } : { isLive: false, label: zh ? '本机' : 'This computer' }
}
