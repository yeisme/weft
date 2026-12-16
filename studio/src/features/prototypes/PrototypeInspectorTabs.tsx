import { useEffect, useState } from 'react'
import {
  Activity,
  CheckCircle2,
  Code2,
  Crosshair,
  GitCompare,
  MapPin,
  RotateCcw,
  Save,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react'
import type {
  CritiqueIssueDTO,
  PrototypeAnnotationDTO,
  PrototypeRevisionDTO,
  PrototypeScreenDTO,
  ScreenObservationReportDTO,
  ScreenRevisionDiffResponse,
  TweakFieldDTO,
} from '../../api/endpoints/prototypes'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'

export interface PrototypeInspectorTabsProps {
  screen: PrototypeScreenDTO
  annotations: PrototypeAnnotationDTO[]
  revisions: PrototypeRevisionDTO[]
  observation?: ScreenObservationReportDTO | null
  tweaksState: Record<string, unknown>
  busy?: boolean
  onApplyEdit: (prompt: string, applyQueuedPins: boolean) => void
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
  tweaksState,
  busy = false,
  onApplyEdit,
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
}: PrototypeInspectorTabsProps) {
  const t = useProtoPlaybookT()
  const locale = useI18nStore((s) => s.locale)
  const [tab, setTab] = useState<'agent' | 'tweaks' | 'pins' | 'code'>('agent')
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

  return (
    <aside
      data-testid="proto-inspector"
      className="flex w-80 shrink-0 flex-col border-l border-[var(--line)] bg-[var(--bg-surface)]"
    >
      <div className="border-b border-[var(--line)] p-2.5">
        <SegmentedPill
          size="xs"
          value={tab}
          onChange={setTab}
          className="w-full"
          options={[
            { value: 'agent', label: t('proto.tabAgent'), testId: 'proto-insp-agent' },
            { value: 'tweaks', label: t('proto.tabTweaks'), count: tweaks.length, testId: 'proto-insp-tweaks' },
            { value: 'pins', label: t('proto.tabPins'), count: openPins.length, testId: 'proto-insp-pins' },
            { value: 'code', label: t('proto.tabCode'), testId: 'proto-insp-code' },
          ]}
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3 space-y-3">
        {tab === 'agent' && (
          <>
            <div className="space-y-2">
              <textarea
                rows={4}
                data-testid="proto-iterate-input"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={t('proto.iteratePlaceholder')}
                className="w-full rounded-[10px] border border-[var(--line)] bg-[var(--bg-well)] p-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--line-strong)]"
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

            {observation?.live_observation && (
              <div
                data-testid="proto-live-telemetry-card"
                className="rounded-[12px] border border-[var(--line)] bg-[var(--bg-well)] p-3 space-y-1.5"
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="inline-flex items-center gap-1 font-semibold text-[var(--ink)]">
                    <Activity className="h-3.5 w-3.5 text-[var(--signal)]" />
                    <span>{locale === 'zh-CN' ? '实时渲染观察' : 'Live DOM Telemetry'}</span>
                  </span>
                  <span className="font-mono text-[10px] text-[var(--ink-3)]">
                    {observation.live_observation.viewport_width}×
                    {observation.live_observation.viewport_height}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5 text-[10px]">
                  <Badge tone={(observation.live_observation.runtime_errors?.length ?? 0) > 0 ? 'danger' : 'ok'}>
                    JS err: {observation.live_observation.runtime_errors?.length ?? 0}
                  </Badge>
                  <Badge tone={observation.live_observation.horizontal_overflow ? 'star' : 'ok'}>
                    {observation.live_observation.horizontal_overflow
                      ? `Overflow ${observation.live_observation.scroll_width}px`
                      : 'No overflow'}
                  </Badge>
                  <Badge tone={(observation.live_observation.broken_images?.length ?? 0) > 0 ? 'danger' : 'neutral'}>
                    Broken img: {observation.live_observation.broken_images?.length ?? 0}
                  </Badge>
                </div>
                {(observation.live_observation.runtime_errors ?? []).slice(0, 2).map((re, idx) => (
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

        {tab === 'tweaks' && (
          <div className="space-y-3">
            {tweaks.length === 0 ? (
              <div className="rounded-[10px] border border-[var(--line)] bg-[var(--bg-well)] p-3 text-xs text-[var(--ink-2)]">
                {t('proto.noTweaks')}
              </div>
            ) : (
              <>
                {tweaks.map((field) => {
                  const val = tweaksState[field.key] ?? field.default ?? ''
                  return (
                    <div
                      key={field.key}
                      data-testid={`proto-tweak-${field.key}`}
                      className="rounded-[10px] border border-[var(--line)] bg-[var(--bg-well)] p-2.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-medium text-[var(--ink)]">{field.label}</span>
                        <span className="font-mono text-[10px] text-[var(--ink-3)]">
                          {String(val)}
                          {field.unit || ''}
                        </span>
                      </div>
                      {field.kind === 'range' ? (
                        <input
                          type="range"
                          min={field.min ?? 0}
                          max={field.max ?? 100}
                          step={field.step ?? 1}
                          value={Number(val) || 0}
                          onChange={(e) => onTweakChange(field, Number(e.target.value))}
                          className="w-full accent-[var(--signal)] cursor-pointer"
                        />
                      ) : field.kind === 'color' ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            value={String(val).startsWith('#') ? String(val) : '#18181b'}
                            onChange={(e) => onTweakChange(field, e.target.value)}
                            className="h-7 w-10 cursor-pointer rounded border border-[var(--line)] bg-transparent"
                          />
                          <span className="font-mono text-[11px] text-[var(--ink-2)]">{String(val)}</span>
                        </div>
                      ) : field.kind === 'select' && field.options?.length ? (
                        <CustomSelect
                          value={String(val)}
                          onChange={(next) => onTweakChange(field, next)}
                          className="w-full"
                          variant="compact"
                          options={field.options.map((o) => ({ value: o, label: o }))}
                        />
                      ) : (
                        <input
                          type="text"
                          value={String(val)}
                          onChange={(e) => onTweakChange(field, e.target.value)}
                          className="h-7 w-full rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--ink)] outline-none"
                        />
                      )}
                    </div>
                  )
                })}
                <Button size="sm" variant="primary" data-testid="proto-save-tweaks-btn" onClick={onSaveTweaks}>
                  <Sliders className="h-3.5 w-3.5" />
                  <span>{t('proto.saveTweaks')}</span>
                </Button>
              </>
            )}
          </div>
        )}

        {tab === 'pins' && (
          <div className="space-y-2">
            {annotations.length === 0 ? (
              <div className="rounded-[10px] border border-[var(--line)] bg-[var(--bg-well)] p-3 text-xs text-[var(--ink-2)]">
                {t('proto.noPins')}
              </div>
            ) : (
              annotations.map((ann) => (
                <div
                  key={ann.id}
                  data-testid={`proto-pin-card-${ann.id}`}
                  className="rounded-[10px] border border-[var(--line)] bg-[var(--bg-well)] p-2.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="inline-flex min-w-0 items-center gap-1 font-mono text-[10px] text-[var(--signal)]">
                      <MapPin className="h-3 w-3 shrink-0" />
                      <span className="truncate">{ann.element_label || ann.selector}</span>
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
                      <Badge tone={ann.status === 'resolved' ? 'ok' : 'star'}>{ann.status}</Badge>
                      <button
                        type="button"
                        aria-label="Delete pin"
                        onClick={() => onDeleteAnnotation(ann.id)}
                        className="rounded p-0.5 text-[var(--ink-3)] hover:text-[var(--danger)] cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                  <p className="text-xs leading-relaxed text-[var(--ink)]">{ann.body}</p>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'code' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--ink-2)]">
                <Code2 className="h-3.5 w-3.5" />
                <span>HTML5 · v{screen.revision}</span>
              </span>
              <Button
                size="xs"
                variant="primary"
                loading={busy}
                data-testid="proto-save-html-btn"
                onClick={() => onSaveHtml(htmlDraft)}
              >
                <Save className="h-3 w-3" />
                <span>{t('proto.saveHtml')}</span>
              </Button>
            </div>
            <textarea
              rows={12}
              data-testid="proto-html-editor"
              value={htmlDraft}
              onChange={(e) => setHtmlDraft(e.target.value)}
              className="w-full rounded-[10px] border border-[var(--line)] bg-[var(--bg-well)] p-2.5 font-mono text-[11px] leading-relaxed text-[var(--ink)] outline-none focus:border-[var(--line-strong)]"
            />
            {revisions.length > 0 && (
              <div className="space-y-1.5 border-t border-[var(--line)] pt-2">
                <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-3)]">
                  <span>{locale === 'zh-CN' ? '版本历史' : 'Revisions'}</span>
                  {onInspectDiff && revisions.length > 1 && (
                    <button
                      type="button"
                      disabled={diffLoading}
                      data-testid="proto-diff-latest-btn"
                      onClick={() => void handleLoadDiff(revisions[1].revision_no, revisions[0].revision_no)}
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-normal normal-case tracking-normal text-[10px] text-[var(--signal)] hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <GitCompare className="h-2.5 w-2.5" />
                      <span>
                        {locale === 'zh-CN'
                          ? `对比 v${revisions[1].revision_no}→v${revisions[0].revision_no}`
                          : `Diff v${revisions[1].revision_no}→v${revisions[0].revision_no}`}
                      </span>
                    </button>
                  )}
                </div>

                {activeDiff && (
                  <div
                    data-testid="proto-revision-diff-panel"
                    className="rounded-[9px] border border-[var(--line-strong)] bg-[var(--bg-canvas)] p-2 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-1 text-[10px]">
                      <span className="font-mono font-medium text-[var(--ink)]">
                        v{activeDiff.from_revision_no} → v{activeDiff.to_revision_no}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[var(--ok)]">+{activeDiff.added_lines}</span>
                        <span className="font-mono text-[var(--danger)]">-{activeDiff.removed_lines}</span>
                        <button
                          type="button"
                          aria-label="Close diff"
                          onClick={() => setActiveDiff(null)}
                          className="rounded p-0.5 text-[var(--ink-3)] hover:text-[var(--ink)] cursor-pointer"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                    <div className="max-h-48 overflow-auto rounded-[6px] border border-[var(--line)] bg-[var(--bg-well)] font-mono text-[10px] leading-relaxed">
                      {activeDiff.lines.length === 0 ? (
                        <div className="px-2 py-1.5 text-[var(--ink-3)]">
                          {locale === 'zh-CN' ? '无内容差异' : 'No line changes'}
                        </div>
                      ) : (
                        activeDiff.lines.map((ln, i) => (
                          <div
                            key={i}
                            className={`whitespace-pre-wrap break-all px-2 py-0.5 ${
                              ln.kind === 'add'
                                ? 'bg-[var(--ok-bg)] text-[var(--ok)]'
                                : ln.kind === 'del'
                                  ? 'bg-[var(--danger-bg)] text-[var(--danger)]'
                                  : 'text-[var(--ink-3)]'
                            }`}
                          >
                            <span className="mr-1.5 select-none opacity-75">
                              {ln.kind === 'add' ? '+' : ln.kind === 'del' ? '-' : ' '}
                            </span>
                            {ln.text}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {revisions.slice(0, 8).map((rev, idx) => (
                  <div
                    key={rev.id}
                    data-testid={`proto-rev-row-${rev.revision_no}`}
                    className="flex items-center justify-between gap-1.5 rounded-[7px] bg-[var(--bg-well)] px-2 py-1 text-[11px]"
                  >
                    <span className="shrink-0 font-mono text-[var(--signal)]">v{rev.revision_no}</span>
                    <span className="min-w-0 flex-1 truncate text-[var(--ink-2)]">
                      {rev.diff_summary || rev.prompt || 'Snapshot'}
                    </span>
                    {onInspectDiff && idx > 0 && (
                      <button
                        type="button"
                        disabled={diffLoading}
                        data-testid={`proto-diff-rev-${rev.revision_no}`}
                        title={
                          locale === 'zh-CN'
                            ? `对比 v${rev.revision_no} 与当前 v${revisions[0].revision_no}`
                            : `Diff v${rev.revision_no} vs latest v${revisions[0].revision_no}`
                        }
                        onClick={() => void handleLoadDiff(rev.revision_no, revisions[0].revision_no)}
                        className="inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--signal)] cursor-pointer"
                      >
                        <GitCompare className="h-2.5 w-2.5" />
                        <span>Diff</span>
                      </button>
                    )}
                    {onRestoreRevision && idx > 0 && (
                      <button
                        type="button"
                        disabled={busy}
                        data-testid={`proto-restore-rev-${rev.revision_no}`}
                        title={locale === 'zh-CN' ? `回退到 v${rev.revision_no}` : `Restore v${rev.revision_no}`}
                        onClick={() => onRestoreRevision(rev.id, rev.revision_no)}
                        className="inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
                      >
                        <RotateCcw className="h-2.5 w-2.5" />
                        <span>{locale === 'zh-CN' ? '恢复' : 'Restore'}</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  )
}
