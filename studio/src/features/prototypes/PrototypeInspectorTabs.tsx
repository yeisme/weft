import { useEffect, useState } from 'react'
import { CheckCircle2, Code2, MapPin, Save, ShieldCheck, Sliders, Sparkles, Trash2 } from 'lucide-react'
import type {
  PrototypeAnnotationDTO,
  PrototypeRevisionDTO,
  PrototypeScreenDTO,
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
  tweaksState: Record<string, unknown>
  busy?: boolean
  onApplyEdit: (prompt: string, applyQueuedPins: boolean) => void
  onRunCritique: () => void
  onTweakChange: (field: TweakFieldDTO, rawValue: unknown) => void
  onSaveTweaks: () => void
  onDeleteAnnotation: (annotationId: string) => void
  onSaveHtml: (html: string) => void
}

export function PrototypeInspectorTabs({
  screen,
  annotations,
  revisions,
  tweaksState,
  busy = false,
  onApplyEdit,
  onRunCritique,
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

  useEffect(() => {
    setHtmlDraft(screen.html ?? '')
  }, [screen.id, screen.revision, screen.html])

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
              </div>
            </div>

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
                  <div className="space-y-1 border-t border-[var(--line)] pt-2">
                    {screen.critique.issues.slice(0, 4).map((iss, idx) => (
                      <div key={idx} className="text-[11px] leading-snug text-[var(--ink-2)]">
                        <span className="font-medium text-[var(--ink)]">[{iss.axis}]</span> {iss.message}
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
              <div className="space-y-1 border-t border-[var(--line)] pt-2">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-3)]">
                  {locale === 'zh-CN' ? '版本历史' : 'Revisions'}
                </div>
                {revisions.slice(0, 6).map((rev) => (
                  <div
                    key={rev.id}
                    className="flex items-center justify-between rounded-[7px] bg-[var(--bg-well)] px-2 py-1 text-[11px]"
                  >
                    <span className="font-mono text-[var(--signal)]">v{rev.revision_no}</span>
                    <span className="truncate pl-2 text-[var(--ink-2)]">
                      {rev.diff_summary || rev.prompt || 'Snapshot'}
                    </span>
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
