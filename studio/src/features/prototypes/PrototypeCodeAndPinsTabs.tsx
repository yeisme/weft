import { Code2, GitCompare, MapPin, RotateCcw, Save, Sliders, Trash2, X } from 'lucide-react'
import type {
  PrototypeAnnotationDTO,
  PrototypeRevisionDTO,
  PrototypeScreenDTO,
  ScreenRevisionDiffResponse,
  TweakFieldDTO,
} from '../../api/endpoints/prototypes'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'

export function PrototypeTweaksTab({
  tweaks,
  tweaksState,
  emptyLabel,
  saveLabel,
  onTweakChange,
  onSaveTweaks,
}: {
  tweaks: TweakFieldDTO[]
  tweaksState: Record<string, unknown>
  emptyLabel: string
  saveLabel: string
  onTweakChange: (field: TweakFieldDTO, rawValue: unknown) => void
  onSaveTweaks: () => void
}) {
  return (
    <div className="space-y-3">
      {tweaks.length === 0 ? (
        <div className="rounded-[10px] border border-[var(--line)] bg-[var(--bg-well)] p-3 text-xs text-[var(--ink-2)]">
          {emptyLabel}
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
            <span>{saveLabel}</span>
          </Button>
        </>
      )}
    </div>
  )
}

export function PrototypePinsTab({
  annotations,
  emptyLabel,
  onDeleteAnnotation,
}: {
  annotations: PrototypeAnnotationDTO[]
  emptyLabel: string
  onDeleteAnnotation: (id: string) => void
}) {
  return (
    <div className="space-y-2">
      {annotations.length === 0 ? (
        <div className="rounded-[10px] border border-[var(--line)] bg-[var(--bg-well)] p-3 text-xs text-[var(--ink-2)]">
          {emptyLabel}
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
  )
}

export function PrototypeCodeTab({
  locale,
  screen,
  htmlDraft,
  saveLabel,
  revisions,
  busy,
  diffLoading,
  activeDiff,
  onChangeHtml,
  onSaveHtml,
  onCloseDiff,
  onLoadDiff,
  onRestoreRevision,
}: {
  locale: string
  screen: PrototypeScreenDTO
  htmlDraft: string
  saveLabel: string
  revisions: PrototypeRevisionDTO[]
  busy: boolean
  diffLoading: boolean
  activeDiff: ScreenRevisionDiffResponse | null
  onChangeHtml: (v: string) => void
  onSaveHtml: (html: string) => void
  onCloseDiff: () => void
  onLoadDiff?: (fromRevNo: number, toRevNo: number) => void
  onRestoreRevision?: (revisionId: string, revisionNo: number) => void
}) {
  return (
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
          <span>{saveLabel}</span>
        </Button>
      </div>
      <textarea
        rows={12}
        data-testid="proto-html-editor"
        value={htmlDraft}
        onChange={(e) => onChangeHtml(e.target.value)}
        className="w-full rounded-[10px] border border-[var(--line)] bg-[var(--bg-well)] p-2.5 font-mono text-[11px] leading-relaxed text-[var(--ink)] outline-none focus:border-[var(--line-strong)]"
      />
      {revisions.length > 0 && (
        <div className="space-y-1.5 border-t border-[var(--line)] pt-2">
          <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-3)]">
            <span>{locale === 'zh-CN' ? '版本历史' : 'Revisions'}</span>
            {onLoadDiff && revisions.length > 1 && (
              <button
                type="button"
                disabled={diffLoading}
                data-testid="proto-diff-latest-btn"
                onClick={() => onLoadDiff(revisions[1].revision_no, revisions[0].revision_no)}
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
                    onClick={onCloseDiff}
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
              {onLoadDiff && idx > 0 && (
                <button
                  type="button"
                  disabled={diffLoading}
                  data-testid={`proto-diff-rev-${rev.revision_no}`}
                  title={
                    locale === 'zh-CN'
                      ? `对比 v${rev.revision_no} 与当前 v${revisions[0].revision_no}`
                      : `Diff v${rev.revision_no} vs latest v${revisions[0].revision_no}`
                  }
                  onClick={() => onLoadDiff(rev.revision_no, revisions[0].revision_no)}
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
  )
}
