import { useState } from 'react'
import { Eye, EyeOff, Loader2, RotateCcw, X } from 'lucide-react'
import type { ProjectRevisionDTO } from '../../api/endpoints/changes'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { useDocsT } from '../../i18n/m18DocsCopy'
import { RenderedRevisionPreview, RevisionDiffView, RevisionReasonPill, type RevisionView } from './RevisionDiffView'
import type { LineDiffSummary } from './ProjectRevisionsDrawer'

/** Format an ISO timestamp with the studio locale; unparseable input is echoed verbatim. */
export function formatRevisionWhen(iso: string, locale: 'zh-CN' | 'en'): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime())
    ? iso
    : new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

const ACTOR_YOU: Record<'zh-CN' | 'en', string> = { 'zh-CN': '我', en: 'You' }

export function RevisionCard({
  rev,
  currentDoc,
  diff,
  readOnly,
  restoring,
  view,
  onRestore,
}: {
  rev: ProjectRevisionDTO
  currentDoc: string
  diff: LineDiffSummary
  readOnly: boolean
  restoring: boolean
  /** Shared `Rendered | Diff` toggle for the whole drawer. */
  view: RevisionView
  onRestore: () => void
}) {
  const { locale, t } = useI18n()
  const dt = useDocsT()
  const [previewing, setPreviewing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const unchanged = rev.markdown_doc === currentDoc

  return (
    <li
      key={rev.id}
      data-testid={`revision-item-${rev.id}`}
      className="rounded-[12px] border border-[var(--line)] bg-[var(--bg-canvas)] p-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-xs font-semibold text-[var(--ink)]">
            {formatRevisionWhen(rev.created_at, locale)}
          </div>
          <div className="mt-0.5 truncate text-[11px] text-[var(--ink-2)]">{rev.title}</div>
        </div>
        <RevisionReasonPill reason={rev.reason} locale={locale} />
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-[var(--ink-3)]">
        {rev.actor && (
          <span>
            {t('revisions.actor', { actor: rev.actor === 'user' ? ACTOR_YOU[locale] : rev.actor })}
          </span>
        )}
        <span className="tabular-nums">{t('revisions.chars', { count: rev.char_count.toLocaleString() })}</span>
      </div>
      <div
        data-testid={`revision-diff-${rev.id}`}
        className="mt-1.5 font-mono text-[10px] tabular-nums text-[var(--ink-2)]"
      >
        {unchanged
          ? t('revisions.sameAsCurrent')
          : t('revisions.diffSummary', { added: diff.added, removed: diff.removed, total: diff.total })}
      </div>

      {previewing &&
        (view === 'diff' ? (
          <div className="mt-2.5">
            <RevisionDiffView from={currentDoc} to={rev.markdown_doc} testId={`revision-visual-${rev.id}`} />
          </div>
        ) : (
          <RenderedRevisionPreview content={rev.markdown_doc} testId={`revision-preview-${rev.id}`} />
        ))}

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <Button
          size="xs"
          variant="ghost"
          data-testid={`revision-preview-btn-${rev.id}`}
          aria-pressed={previewing}
          onClick={() => setPreviewing((v) => !v)}
        >
          {previewing ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
          <span>{previewing ? t('revisions.hidePreview') : t('revisions.preview')}</span>
        </Button>
        <Button
          size="xs"
          variant="secondary"
          data-testid={`revision-restore-${rev.id}`}
          disabled={readOnly || unchanged || restoring}
          aria-expanded={confirming}
          title={readOnly ? t('revisions.readOnly') : confirming ? dt('restoreConfirmAccept') : dt('restoreConfirmShow')}
          onClick={() => setConfirming((v) => !v)}
        >
          {restoring ? <Loader2 className="h-3 w-3 animate-spin" /> : <RotateCcw className="h-3 w-3" />}
          <span>{restoring ? t('revisions.restoring') : confirming ? dt('restoreConfirmAccept') : t('revisions.restore')}</span>
        </Button>
      </div>

      {confirming && (
        <div
          role="alertdialog"
          aria-label={dt('restoreConfirmTitle')}
          data-testid={`revision-restore-confirm-${rev.id}`}
          className="mt-2 rounded-[10px] border border-[var(--line-strong)] bg-[var(--bg-surface)] p-2.5"
        >
          <p className="text-[11px] font-semibold text-[var(--ink)]">{dt('restoreConfirmTitle')}</p>
          <p className="mt-1 text-[10.5px] leading-relaxed text-[var(--ink-2)]">
            {dt('restoreConfirmBody', { added: diff.added, removed: diff.removed })}
          </p>
          <div className="mt-2 flex items-center justify-end gap-1.5">
            <Button size="xs" variant="ghost" data-testid={`revision-restore-cancel-${rev.id}`} onClick={() => setConfirming(false)}>
              <X className="h-3 w-3" />
              <span>{dt('restoreConfirmCancel')}</span>
            </Button>
            <Button
              size="xs"
              variant="primary"
              data-testid={`revision-restore-accept-${rev.id}`}
              disabled={readOnly || restoring}
              onClick={() => {
                setConfirming(false)
                onRestore()
              }}
            >
              <RotateCcw className="h-3 w-3" />
              <span>{dt('restoreConfirmAccept')}</span>
            </Button>
          </div>
        </div>
      )}
    </li>
  )
}
