import { useEffect, useState } from 'react'
import { Activity, CheckCircle2, Crosshair, ShieldCheck, Sparkles, Wand2 } from 'lucide-react'
import type {
  CritiqueIssueDTO,
  PrototypeAnnotationDTO,
  PrototypeRevisionDTO,
  PrototypeScreenDTO,
  ScreenObservationDTO,
  ScreenObservationReportDTO,
  ScreenRevisionDiffResponse,
  TweakFieldDTO,
} from '../../api/endpoints/prototypes'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'
import { useV3InteropT } from '../../i18n/v3InteropCopy'
import { DesignLintPanel } from './DesignLintPanel'
import { PrototypeBlockKit, type PrototypeEngineInfo } from './PrototypeBlockKit'
import { PrototypeCodeTab, PrototypePinsTab, PrototypeTweaksTab } from './PrototypeCodeAndPinsTabs'

export interface PrototypeInspectorTabsProps {
  prototypeId?: string
  screen: PrototypeScreenDTO
  annotations: PrototypeAnnotationDTO[]
  revisions: PrototypeRevisionDTO[]
  observation?: ScreenObservationReportDTO | null
  liveObservation?: ScreenObservationDTO | null
  engine: PrototypeEngineInfo
  width?: number
  tweaksState: Record<string, unknown>
  busy?: boolean
  onApplyEdit: (prompt: string, applyQueuedPins: boolean) => void
  onOpenAiSettings: () => void
  onRunCritique: () => void
  onAutoFix?: (resolveQueuedPins: boolean) => void
  onRestoreRevision?: (revisionId: string, revisionNo: number) => void
  onHighlightSelector?: (selector: string) => void
  onAskAgentFixIssue?: (issue: CritiqueIssueDTO) => void
  onInspectDiff?: (fromRevNo: number, toRevNo: number) => Promise<ScreenRevisionDiffResponse>
  onTweakChange: (field: TweakFieldDTO, rawValue: unknown) => void
  onSaveTweaks: () => void
  onDeleteAnnotation: (annotationId: string) => void
  onSaveHtml: (html: string) => void
}

export function PrototypeInspectorTabs({
  screen,
  annotations,
  revisions,
  observation,
  liveObservation,
  engine,
  width = 296,
  tweaksState,
  busy = false,
  onApplyEdit,
  onOpenAiSettings,
  onRunCritique,
  onAutoFix,
  onRestoreRevision,
  onHighlightSelector,
  onAskAgentFixIssue,
  onInspectDiff,
  onTweakChange,
  onSaveTweaks,
  onDeleteAnnotation,
  onSaveHtml,
  prototypeId,
}: PrototypeInspectorTabsProps) {
  const t = useProtoPlaybookT()
  const tv = useV3InteropT()
  const locale = useI18nStore((s) => s.locale)
  const [tab, setTab] = useState<'agent' | 'lint' | 'tweaks' | 'pins' | 'code'>('agent')
  const [prompt, setPrompt] = useState('')
  const [htmlDraft, setHtmlDraft] = useState(screen.html ?? '')
  const [activeDiff, setActiveDiff] = useState<ScreenRevisionDiffResponse | null>(null)
  const [diffLoading, setDiffLoading] = useState(false)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setHtmlDraft(screen.html ?? '')
      setActiveDiff(null)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [screen.id, screen.revision, screen.html])

  const handleLoadDiff = async (fromRevNo: number, toRevNo: number) => {
    if (!onInspectDiff) return
    setDiffLoading(true)
    try {
      const res = await onInspectDiff(fromRevNo, toRevNo)
      setActiveDiff(res)
    } catch {
      setActiveDiff(null)
    } finally {
      setDiffLoading(false)
    }
  }

  const openPins = annotations.filter((a) => a.status !== 'resolved')
  const tweaks = screen.tweaks_schema ?? []
  const effectiveLive =
    liveObservation && liveObservation.viewport_width > 0 && liveObservation.viewport_height > 0
      ? liveObservation
      : observation?.live_observation &&
          observation.live_observation.viewport_width > 0 &&
          observation.live_observation.viewport_height > 0
        ? observation.live_observation
        : (liveObservation ?? observation?.live_observation ?? null)
  const dimsLabel =
    effectiveLive && effectiveLive.viewport_width > 0 && effectiveLive.viewport_height > 0
      ? `${effectiveLive.viewport_width}×${effectiveLive.viewport_height}`
      : locale === 'zh-CN'
        ? '采样中…'
        : 'Sampling…'

  return (
    <aside
      data-testid="proto-inspector"
      style={{ width }}
      className="l8-inspector flex shrink-0 flex-col border-l border-[var(--line)] bg-[var(--bg-surface)]"
    >
      <div className="border-b border-[var(--line)] p-2.5">
        {/* Counts ride as superscripts instead of pills, so all five tabs fit the default 296px width in
            both locales, even with Tweaks and Pins counted. */}
        <SegmentedPill
          size="xs"
          value={tab}
          onChange={setTab}
          className="w-full"
          options={[
            { value: 'agent', label: t('proto.tabAgent'), testId: 'proto-insp-agent' },
            ...(prototypeId ? [{ value: 'lint' as const, label: tv('lint.tab'), testId: 'proto-insp-lint' }] : []),
            { value: 'tweaks', label: <TabLabel text={t('proto.tabTweaks')} count={tweaks.length} />, testId: 'proto-insp-tweaks' },
            { value: 'pins', label: <TabLabel text={t('proto.tabPins')} count={openPins.length} />, testId: 'proto-insp-pins' },
            { value: 'code', label: t('proto.tabCode'), testId: 'proto-insp-code' },
          ]}
        />
      </div>

      {/* pb-24: the stage fades out behind the Agent dock, so every tab can scroll its last card clear of it. */}
      <div className="min-h-0 flex-1 overflow-y-auto p-3 pb-24 space-y-3">
        {tab === 'agent' && (
          <>
            <PrototypeBlockKit
              locale={locale}
              engine={engine}
              busy={busy}
              onInsertBlock={(inst) => onApplyEdit(inst, false)}
              onOpenAiSettings={onOpenAiSettings}
            />

            <div className="space-y-2">
              <textarea
                rows={3}
                data-testid="proto-iterate-input"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={t('proto.iteratePlaceholder')}
                className="l8-inspector-textarea w-full rounded-[10px] border border-[var(--line)] bg-[var(--bg-well)] p-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--line-strong)]"
              />
              <div className="flex flex-col gap-1.5">
                <Button
                  size="sm"
                  variant="primary"
                  loading={busy}
                  data-testid="proto-apply-edit-btn"
                  disabled={!prompt.trim()}
                  onClick={() => {
                    onApplyEdit(prompt.trim(), false)
                    setPrompt('')
                  }}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{t('proto.applyEdit')}</span>
                </Button>

                {openPins.length > 0 && (
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={busy}
                    data-testid="proto-resolve-pins-btn"
                    className="l8-inspector-secondary"
                    onClick={() => {
                      onApplyEdit(prompt.trim() || 'Resolve queued element pins', true)
                      setPrompt('')
                    }}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-[var(--ok)]" />
                    <span>{t('proto.applyQueuedPins', { count: openPins.length })}</span>
                  </Button>
                )}

                <Button
                  size="sm"
                  variant="secondary"
                  loading={busy}
                  data-testid="proto-critique-btn"
                  className="l8-inspector-secondary"
                  onClick={onRunCritique}
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>{t('proto.runCritique')}</span>
                </Button>

                {onAutoFix && (screen.critique?.issues?.length ?? observation?.critique?.issues?.length ?? 0) > 0 && (
                  <Button
                    size="sm"
                    variant="primary"
                    loading={busy}
                    data-testid="proto-autofix-btn"
                    onClick={() => onAutoFix(openPins.length > 0)}
                  >
                    <Wand2 className="h-3.5 w-3.5" />
                    <span>
                      {locale === 'zh-CN' ? '自动修复并复验' : 'Auto-Fix & Re-Verify'}
                    </span>
                  </Button>
                )}
              </div>
            </div>

            {effectiveLive && (
              <div
                data-testid="proto-live-telemetry-card"
                className="rounded-[12px] border border-[var(--line)] bg-[var(--bg-well)] p-3 space-y-1.5"
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="inline-flex items-center gap-1 font-semibold text-[var(--ink)]">
                    <Activity className="h-3.5 w-3.5 text-[var(--signal)]" />
                    <span>{locale === 'zh-CN' ? '实时渲染观察' : 'Live DOM Telemetry'}</span>
                  </span>
                  <span data-testid="proto-live-dims" className="font-mono text-[10px] text-[var(--ink-3)]">
                    {dimsLabel}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5 text-[10px]">
                  <Badge tone={(effectiveLive.runtime_errors?.length ?? 0) > 0 ? 'danger' : 'ok'}>
                    JS err: {effectiveLive.runtime_errors?.length ?? 0}
                  </Badge>
                  <Badge tone={effectiveLive.horizontal_overflow ? 'star' : 'ok'}>
                    {effectiveLive.horizontal_overflow
                      ? `Overflow ${effectiveLive.scroll_width}px`
                      : 'No overflow'}
                  </Badge>
                  <Badge tone={(effectiveLive.broken_images?.length ?? 0) > 0 ? 'danger' : 'neutral'}>
                    Broken img: {effectiveLive.broken_images?.length ?? 0}
                  </Badge>
                </div>
                {(effectiveLive.runtime_errors ?? []).slice(0, 2).map((re, idx) => (
                  <div key={idx} className="truncate font-mono text-[10px] text-[var(--danger)]">
                    {re.kind}: {re.message}
                  </div>
                ))}
              </div>
            )}

            {screen.critique && (
              <div
                data-testid="proto-critique-card"
                className="rounded-[12px] border border-[var(--line)] bg-[var(--bg-well)] p-3 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--ink)]">{t('proto.critiqueScore')}</span>
                  <Badge tone={screen.critique.composite >= 8 ? 'ok' : 'star'}>
                    {screen.critique.composite.toFixed(1)} / 10
                  </Badge>
                </div>
                <div className="space-y-1.5">
                  {Object.entries(screen.critique.scores ?? {}).map(([axis, val]) => {
                    const pct = val <= 10 ? val * 10 : val
                    return (
                      <div key={axis} className="space-y-0.5">
                        <div className="flex justify-between text-[10px] text-[var(--ink-2)]">
                          <span className="capitalize">{axis}</span>
                          <span className="font-mono">{val <= 10 ? `${val.toFixed(1)}/10` : Math.round(val)}</span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-[var(--bg-surface)]">
                          <div
                            className="h-full rounded-full bg-[var(--signal)]"
                            style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                          />
                        </div>
                      </div>
                    )
                  })}
                </div>
                {(screen.critique.issues ?? []).length > 0 && (
                  <div className="space-y-1.5 border-t border-[var(--line)] pt-2">
                    {screen.critique.issues.slice(0, 8).map((iss, idx) => (
                      <div
                        key={idx}
                        data-testid={`proto-critique-issue-${idx}`}
                        className="rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)]/80 p-2 text-[11px] leading-snug text-[var(--ink-2)] space-y-1"
                      >
                        <div>
                          <span className="font-medium text-[var(--ink)]">[{iss.axis}]</span> {iss.message}
                        </div>
                        {(iss.selector || onAskAgentFixIssue) && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            {iss.selector && onHighlightSelector && (
                              <button
                                type="button"
                                data-testid={`proto-issue-highlight-${idx}`}
                                title={locale === 'zh-CN' ? '在预览中高亮定位元素' : 'Highlight element in live preview'}
                                onClick={() => onHighlightSelector(iss.selector!)}
                                className="inline-flex max-w-[160px] items-center gap-1 rounded-[5px] border border-[var(--line)] bg-[var(--bg-well)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--signal)] hover:border-[var(--line-strong)] cursor-pointer"
                              >
                                <Crosshair className="h-2.5 w-2.5 shrink-0" />
                                <span className="truncate">{iss.selector}</span>
                              </button>
                            )}
                            {onAskAgentFixIssue && (
                              <button
                                type="button"
                                data-testid={`proto-issue-ask-agent-${idx}`}
                                onClick={() => onAskAgentFixIssue(iss)}
                                className="inline-flex items-center gap-1 rounded-[5px] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--signal)] cursor-pointer"
                              >
                                <Sparkles className="h-2.5 w-2.5" />
                                <span>{locale === 'zh-CN' ? '让 Agent 修' : 'Ask Agent'}</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {tab === 'lint' && prototypeId && (
          <DesignLintPanel
            prototypeId={prototypeId}
            screen={screen}
            busy={busy}
            onHighlightSelector={onHighlightSelector}
            onApplyEdit={onApplyEdit}
            onAskAgentFixIssue={onAskAgentFixIssue}
          />
        )}

        {tab === 'tweaks' && (
          <PrototypeTweaksTab
            tweaks={tweaks}
            tweaksState={tweaksState}
            emptyLabel={t('proto.noTweaks')}
            saveLabel={t('proto.saveTweaks')}
            onTweakChange={onTweakChange}
            onSaveTweaks={onSaveTweaks}
          />
        )}

        {tab === 'pins' && (
          <PrototypePinsTab
            annotations={annotations}
            emptyLabel={t('proto.noPins')}
            onDeleteAnnotation={onDeleteAnnotation}
          />
        )}

        {tab === 'code' && (
          <PrototypeCodeTab
            locale={locale}
            screen={screen}
            htmlDraft={htmlDraft}
            saveLabel={t('proto.saveHtml')}
            revisions={revisions}
            busy={busy}
            diffLoading={diffLoading}
            activeDiff={activeDiff}
            onChangeHtml={setHtmlDraft}
            onSaveHtml={onSaveHtml}
            onCloseDiff={() => setActiveDiff(null)}
            onLoadDiff={onInspectDiff ? (from, to) => void handleLoadDiff(from, to) : undefined}
            onRestoreRevision={onRestoreRevision}
          />
        )}
      </div>
    </aside>
  )
}

function TabLabel({ text, count }: { text: string; count: number }) {
  return (
    <span className="inline-flex items-start">
      {text}
      {count > 0 && <sup className="ml-0.5 font-mono text-[9px] leading-none tabular-nums text-[var(--ink-3)]">{count}</sup>}
    </span>
  )
}
