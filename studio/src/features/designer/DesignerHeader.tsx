import { Link } from 'react-router-dom'
import { ArrowLeft, Copy, FileCode2, History, Languages, Save, SlidersHorizontal } from 'lucide-react'
import { buildLibraryUrl, type DesignerMode } from '../../app/router'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'

interface DesignerHeaderProps {
  repo: string
  pkg: string
  id: string
  version: string
  roleName: string
  locale: string
  mode: DesignerMode
  dirty: boolean
  readOnly: boolean
  saving: boolean
  showMirror: boolean
  onSwitchMode: (mode: DesignerMode) => void
  onToggleMirror: () => void
  onCopyRef: () => void
  onSave: () => void
}

export function DesignerHeader({
  repo,
  pkg,
  id,
  version,
  roleName,
  locale,
  mode,
  dirty,
  readOnly,
  saving,
  showMirror,
  onSwitchMode,
  onToggleMirror,
  onCopyRef,
  onSave,
}: DesignerHeaderProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-panel)] px-4 py-2 text-xs">
      <div className="flex min-w-0 items-center gap-2">
        <Link
          to={buildLibraryUrl({ repo })}
          className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Library
        </Link>
        <span className="text-[var(--text-muted)]">/</span>
        <span className="truncate font-mono font-semibold text-[var(--text-primary)]">
          {pkg}/{id}
        </span>
        <Badge tone="neutral" className="font-mono">
          v{version}
        </Badge>
        <Badge tone="info" className="font-mono">
          {roleName}.{locale}
        </Badge>
        {dirty && <Badge tone="amber">Unsaved</Badge>}
        {readOnly && <Badge tone="amber">Read-only</Badge>}
      </div>

      <div className="flex items-center gap-1.5">
        <div className="inline-flex rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] p-0.5">
          <button
            type="button"
            onClick={() => onSwitchMode('prompt')}
            className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
              mode === 'prompt'
                ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <FileCode2 className="h-3.5 w-3.5" />
            Prompt
          </button>
          <button
            type="button"
            onClick={() => onSwitchMode('contract')}
            className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
              mode === 'contract'
                ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Contract &amp; QA
          </button>
          <button
            type="button"
            onClick={() => onSwitchMode('evidence')}
            className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
              mode === 'evidence'
                ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            Evidence
          </button>
        </div>

        {mode === 'prompt' && (
          <Button
            variant={showMirror ? 'secondary' : 'ghost'}
            size="sm"
            onClick={onToggleMirror}
          >
            <Languages className="h-3.5 w-3.5" />
            Mirror
          </Button>
        )}

        <Button variant="ghost" size="sm" onClick={onCopyRef}>
          <Copy className="h-3.5 w-3.5" />
          Ref
        </Button>

        <Button
          variant="primary"
          size="sm"
          disabled={!dirty || saving || readOnly}
          onClick={onSave}
        >
          <Save className="h-3.5 w-3.5" />
          {saving ? 'Saving…' : 'Save (⌘S)'}
        </Button>
      </div>
    </div>
  )
}
