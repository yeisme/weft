import {
  Copy,
  FileCode2,
  FileDiff,
  History,
  Languages,
  Link2,
  Lock,
  PanelLeft,
  Save,
  SlidersHorizontal,
  Wand2,
} from 'lucide-react'
import type { DesignerMode } from '../../app/router'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'

interface DesignerHeaderProps {
  pkg: string
  id: string
  version: string
  roleName: string
  locale: string
  mode: DesignerMode
  dirty: boolean
  readOnly: boolean
  writeDisabled: boolean
  saving: boolean
  showMirror: boolean
  sidebarCollapsed: boolean
  linkedAssetCount: number
  onToggleSidebar: () => void
  onSwitchMode: (mode: DesignerMode) => void
  onToggleMirror: () => void
  onOpenDiffHistory: () => void
  onOpenLinkAsset: () => void
  onCopyRef: () => void
  onSave: () => void
}

export function DesignerHeader({
  pkg,
  id,
  version,
  roleName,
  locale,
  mode,
  dirty,
  readOnly,
  writeDisabled,
  saving,
  showMirror,
  sidebarCollapsed,
  linkedAssetCount,
  onToggleSidebar,
  onSwitchMode,
  onToggleMirror,
  onOpenDiffHistory,
  onOpenLinkAsset,
  onCopyRef,
  onSave,
}: DesignerHeaderProps) {
  const { t } = useI18n()

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-panel)] px-5 py-2.5 text-xs">
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          onClick={onToggleSidebar}
          title={t('designer.toggleSidebar')}
          aria-label={t('designer.toggleSidebar')}
          className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors cursor-pointer ${
            sidebarCollapsed
              ? 'bg-[var(--bg-well)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              : 'bg-[var(--bg-active)] text-[var(--text-primary)]'
          }`}
        >
          <PanelLeft className="h-3.5 w-3.5" />
        </button>

        <span className="truncate font-mono font-semibold text-[var(--text-primary)]">
          {pkg}/{id}
        </span>
        <Badge tone="neutral" className="font-mono">
          v{version}
        </Badge>
        <Badge tone="info" className="font-mono">
          {roleName}.{locale}
        </Badge>
        {dirty && <Badge tone="amber">{t('designer.unsaved')}</Badge>}
        {readOnly && (
          <Badge tone="amber">
            <Lock className="h-2.5 w-2.5" />
            {t('designer.readOnly')}
          </Badge>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <div className="inline-flex rounded-full bg-[var(--bg-canvas)] p-0.5">
          <button
            type="button"
            onClick={() => onSwitchMode('compose')}
            className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] cursor-pointer"
          >
            <Wand2 className="h-3.5 w-3.5" />
            {t('nav.modeCompose')}
          </button>
          <button
            type="button"
            onClick={() => onSwitchMode('prompt')}
            className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
              mode === 'prompt'
                ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <FileCode2 className="h-3.5 w-3.5" />
            {t('designer.modePrompt')}
          </button>
          <button
            type="button"
            onClick={() => onSwitchMode('contract')}
            className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
              mode === 'contract'
                ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            {t('designer.modeContract')}
          </button>
          <button
            type="button"
            onClick={() => onSwitchMode('evidence')}
            className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
              mode === 'evidence'
                ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            {t('designer.modeEvidence')}
          </button>
        </div>

        {linkedAssetCount === 0 && !writeDisabled && (
          <Button variant="ghost" size="xs" onClick={onOpenLinkAsset}>
            <Link2 className="h-3 w-3" />
            {t('library.linkAsset')}
          </Button>
        )}

        {mode === 'prompt' && (
          <Button
            variant={showMirror ? 'secondary' : 'ghost'}
            size="xs"
            onClick={onToggleMirror}
          >
            <Languages className="h-3 w-3" />
            {t('designer.mirror')}
          </Button>
        )}

        <Button variant="ghost" size="xs" onClick={onOpenDiffHistory}>
          <FileDiff className="h-3 w-3" />
          {t('designer.diffHistory')}
        </Button>

        <Button variant="ghost" size="xs" onClick={onCopyRef}>
          <Copy className="h-3 w-3" />
          {t('designer.ref')}
        </Button>

        {mode === 'prompt' && (
          <Button
            variant="primary"
            size="xs"
            disabled={!dirty || saving || readOnly || writeDisabled}
            onClick={onSave}
          >
            <Save className="h-3 w-3" />
            {saving ? t('designer.saving') : t('designer.save')}
          </Button>
        )}
      </div>
    </div>
  )
}
