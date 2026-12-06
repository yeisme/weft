import { useMemo, useState } from 'react'
import { AlertTriangle, FileDiff, RefreshCw, Upload } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import type { DraftConflict } from '../../state/drafts'

interface ConflictBannerProps {
  conflict: DraftConflict
  localText: string
  serverText?: string
  busy?: boolean
  onReload: () => void
  onForceOverwrite: () => void
}

interface DiffLine {
  kind: 'same' | 'removed' | 'added'
  text: string
}

function buildInlineDiff(serverText: string, localText: string): DiffLine[] {
  const a = serverText.split('\n')
  const b = localText.split('\n')
  const max = Math.max(a.length, b.length)
  const out: DiffLine[] = []
  for (let i = 0; i < max; i += 1) {
    const sa = a[i]
    const sb = b[i]
    if (sa === sb && sa !== undefined) {
      out.push({ kind: 'same', text: sa })
    } else {
      if (sa !== undefined) out.push({ kind: 'removed', text: sa })
      if (sb !== undefined) out.push({ kind: 'added', text: sb })
    }
  }
  return out
}

export function ConflictBanner({
  conflict,
  localText,
  serverText,
  busy = false,
  onReload,
  onForceOverwrite,
}: ConflictBannerProps) {
  const { locale } = useI18n()
  const isZh = locale === 'zh-CN'
  const [showDiff, setShowDiff] = useState(false)
  const [confirmOverwrite, setConfirmOverwrite] = useState(false)

  const diffLines = useMemo(
    () => (showDiff ? buildInlineDiff(serverText ?? '', localText) : []),
    [localText, serverText, showDiff],
  )

  return (
    <div
      role="alert"
      className="bg-[var(--amber-bg)] px-5 py-3 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[var(--amber)]">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            <strong>{isZh ? '检测到版本冲突' : 'Conflict detected'}</strong> ({conflict.origin} ·{' '}
            <code className="font-mono">{conflict.serverRevision}</code>)
            {isZh ? '，您的本地草稿已完整保留。' : '. Your local draft was preserved.'}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <Button variant="secondary" size="xs" onClick={() => setShowDiff((v) => !v)}>
            <FileDiff className="h-3 w-3" />
            {showDiff ? (isZh ? '隐藏差异' : 'Hide Diff') : (isZh ? '行内对比' : 'Inline Diff')}
          </Button>
          <Button variant="secondary" size="xs" disabled={busy} onClick={onReload}>
            <RefreshCw className="h-3 w-3" />
            {isZh ? '重新加载磁盘' : 'Reload Disk'}
          </Button>
          {confirmOverwrite ? (
            <Button
              variant="danger"
              size="xs"
              disabled={busy}
              onClick={() => {
                setConfirmOverwrite(false)
                onForceOverwrite()
              }}
            >
              <Upload className="h-3 w-3" />
              {isZh ? '确认强制覆盖 (If-Match)' : 'Confirm Overwrite (If-Match)'}
            </Button>
          ) : (
            <Button
              variant="danger"
              size="xs"
              disabled={busy}
              onClick={() => setConfirmOverwrite(true)}
            >
              <Upload className="h-3 w-3" />
              {isZh ? '覆盖磁盘版本' : 'Overwrite Server'}
            </Button>
          )}
        </div>
      </div>

      {showDiff && (
        <div className="mt-3 max-h-56 overflow-auto rounded-2xl bg-[var(--bg-canvas)] p-3 font-mono text-[11px]">
          <div className="mb-1.5 flex items-center gap-3 text-[10px] text-[var(--text-muted)]">
            <span className="text-[var(--danger)]">{isZh ? '- 磁盘最新版本' : '- Server on disk'}</span>
            <span className="text-[var(--emerald)]">{isZh ? '+ 本地编辑草稿' : '+ Your local draft'}</span>
          </div>
          {diffLines.map((line, idx) => (
            <div
              key={idx}
              className={
                line.kind === 'added'
                  ? 'bg-[var(--emerald-bg)] text-[var(--emerald)]'
                  : line.kind === 'removed'
                    ? 'bg-[var(--danger-bg)] text-[var(--danger)]'
                    : 'text-[var(--text-muted)]'
              }
            >
              <span className="mr-2 select-none">
                {line.kind === 'added' ? '+' : line.kind === 'removed' ? '-' : ' '}
              </span>
              {line.text || ' '}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
