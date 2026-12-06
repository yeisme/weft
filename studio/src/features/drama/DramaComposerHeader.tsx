import { ExternalLink, Loader2, Save, Shield, Sparkles, Wand2 } from 'lucide-react'
import type { DramaItemStatus } from '../../api/types.gen'
import type { AccentPalette, CreativeIconName } from '../../components/icons/CreativeIcon'
import { IconPickerPopover } from '../../components/icons/IconPickerPopover'
import { Button } from '../../components/ui/Button'
import { CustomSelect, type CustomSelectOption } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'
import { getStageLabel } from './dramaConstants'

interface DramaComposerHeaderProps {
  title: string
  icon: CreativeIconName | string
  accent: AccentPalette
  status: DramaItemStatus
  statusOptions: CustomSelectOption[]
  solutionLabel?: string
  writeDisabled: boolean
  saving: boolean
  onChangeTitle: (next: string) => void
  onChangeIcon: (next: CreativeIconName) => void
  onChangeStatus: (next: DramaItemStatus) => void
  onOpenSourceWorkbench?: () => void
  onSave: () => void
}

export function DramaComposerHeader({
  title,
  icon,
  accent,
  status,
  statusOptions,
  solutionLabel,
  writeDisabled,
  saving,
  onChangeTitle,
  onChangeIcon,
  onChangeStatus,
  onOpenSourceWorkbench,
  onSave,
}: DramaComposerHeaderProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-5 py-4">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <IconPickerPopover
          icon={icon}
          accent={accent}
          showAccentPicker={false}
          size="sm"
          disabled={writeDisabled}
          onChange={({ icon: nextIcon }) => onChangeIcon(nextIcon)}
        />
        <div className="min-w-0 flex-1 space-y-0.5">
          <input
            value={title}
            disabled={writeDisabled}
            aria-label={t('drama.itemTitleAria')}
            onChange={(e) => onChangeTitle(e.target.value)}
            className="w-full truncate rounded-lg bg-transparent px-1 text-base font-semibold tracking-tight text-[var(--text-primary)] focus:bg-[var(--bg-well)] focus:outline-none"
          />
          <div className="flex flex-wrap items-center gap-2 px-1 text-[11px] text-[var(--text-muted)]">
            {solutionLabel && onOpenSourceWorkbench ? (
              <>
                <span className="font-mono">{solutionLabel}</span>
                <button
                  type="button"
                  onClick={onOpenSourceWorkbench}
                  className="inline-flex items-center gap-1 text-[var(--info)] hover:underline cursor-pointer"
                >
                  <span>{t('drama.openInSourceWorkbench')}</span>
                  <ExternalLink className="h-3 w-3" />
                </button>
              </>
            ) : (
              <span>{isZh ? '自由编排提示词卡片' : 'Custom prompt composer card'}</span>
            )}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <CustomSelect
          variant="compact"
          value={status}
          options={statusOptions}
          disabled={writeDisabled}
          ariaLabel={t('drama.itemStatusAria')}
          onChange={(val) => onChangeStatus(val as DramaItemStatus)}
          className="w-28"
        />
        <Button
          variant="primary"
          size="sm"
          disabled={writeDisabled || saving}
          data-testid="drama-save-item-btn"
          onClick={onSave}
        >
          {saving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Save className="h-3.5 w-3.5" />
          )}
          <span>{saving ? t('designer.saving') : t('lightbox.save')}</span>
        </Button>
      </div>
    </div>
  )
}

export interface UpstreamSnippet {
  id: string
  stage: string
  title: string
  snippet: string
}

export function DramaComposerSubBar({
  isCharacterStage,
  subTab,
  kitCollectionId,
  upstreamSnippets,
  writeDisabled,
  onChangeSubTab,
  onInjectUpstream,
}: {
  isCharacterStage: boolean
  subTab: 'prompt' | 'visual_lock'
  kitCollectionId?: string
  upstreamSnippets: UpstreamSnippet[]
  writeDisabled: boolean
  onChangeSubTab: (tab: 'prompt' | 'visual_lock') => void
  onInjectUpstream: (snippet: string, title: string) => void
}) {
  const { locale, t } = useI18n()
  if (!isCharacterStage && !(upstreamSnippets.length > 0 && subTab === 'prompt')) return null

  return (
    <div className="space-y-2.5 border-b border-[var(--border-hairline)] px-5 py-3">
      {isCharacterStage && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-full bg-[var(--bg-well)] p-0.5 text-xs">
            <button
              type="button"
              data-testid="drama-char-tab-prompt"
              onClick={() => onChangeSubTab('prompt')}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-medium transition-colors cursor-pointer ${
                subTab === 'prompt'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Wand2 className="h-3.5 w-3.5" />
              <span>{t('drama.tabPromptCompile')}</span>
            </button>
            <button
              type="button"
              data-testid="drama-char-tab-lock"
              onClick={() => onChangeSubTab('visual_lock')}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-medium transition-colors cursor-pointer ${
                subTab === 'visual_lock'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Shield className="h-3.5 w-3.5" />
              <span>{t('drama.tabVisualLock')}</span>
            </button>
          </div>
          {kitCollectionId && (
            <span className="rounded-full bg-[var(--emerald-bg)] px-2.5 py-1 font-mono text-[10px] text-[var(--emerald)]">
              Kit · {kitCollectionId.slice(0, 12)}
            </span>
          )}
        </div>
      )}

      {upstreamSnippets.length > 0 && subTab === 'prompt' && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
            <Sparkles className="h-3 w-3 text-[var(--amber)]" />
            {t('drama.upstreamContext')}:
          </span>
          {upstreamSnippets.map((up) => (
            <button
              key={up.id}
              type="button"
              disabled={writeDisabled}
              title={up.snippet}
              onClick={() => onInjectUpstream(up.snippet, up.title)}
              className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-well)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:pointer-events-none cursor-pointer"
            >
              <span className="opacity-60">{getStageLabel(up.stage, locale, true)}</span>
              <span className="max-w-[120px] truncate font-medium">{up.title}</span>
              <span className="text-[var(--amber)]">+</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
