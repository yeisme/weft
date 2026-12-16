import {
  ArrowLeft,
  BookMarked,
  FileCode2,
  FileText,
  GitBranch,
  MapPin,
  Monitor,
  Play,
  Smartphone,
  Square,
  Tablet,
} from 'lucide-react'
import type { DesignSystemDTO, PrototypeDTO } from '../../api/endpoints/prototypes'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'

export function PrototypeWorkbenchHeader({
  locale,
  proto,
  device,
  previewState,
  activeDs,
  designSystems,
  pinMode,
  playMode,
  syncPending,
  distillPending,
  onBack,
  onOpenProject,
  onChangeDevice,
  onChangePreviewState,
  onSwitchDesignSystem,
  onTogglePinMode,
  onTogglePlayMode,
  onSyncCanvas,
  onDistill,
  onOpenHandoff,
}: {
  locale: string
  proto: PrototypeDTO
  device: 'desktop' | 'tablet' | 'mobile'
  previewState: 'default' | 'loading' | 'empty' | 'error'
  activeDs?: DesignSystemDTO
  designSystems: DesignSystemDTO[]
  pinMode: boolean
  playMode: boolean
  syncPending: boolean
  distillPending: boolean
  onBack: () => void
  onOpenProject: (projectId: string) => void
  onChangeDevice: (v: 'desktop' | 'tablet' | 'mobile') => void
  onChangePreviewState: (v: 'default' | 'loading' | 'empty' | 'error') => void
  onSwitchDesignSystem: (id: string) => void
  onTogglePinMode: () => void
  onTogglePlayMode: () => void
  onSyncCanvas: () => void
  onDistill: () => void
  onOpenHandoff: () => void
}) {
  const t = useProtoPlaybookT()
  return (
    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--bg-surface)] px-3 py-2">
      <div className="flex min-w-0 items-center gap-2">
        <Button size="xs" variant="ghost" onClick={onBack}>
          <ArrowLeft className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{t('proto.backToList')}</span>
        </Button>
        <span className="truncate text-xs font-semibold text-[var(--ink)]">{proto.title}</span>
        {proto.project_id && (
          <button
            type="button"
            data-testid="proto-source-project-link"
            onClick={() => onOpenProject(proto.project_id!)}
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-well)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--signal)] cursor-pointer"
          >
            <FileText className="h-2.5 w-2.5" />
            <span>{locale === 'zh-CN' ? '源文档' : 'Source Doc'}</span>
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <SegmentedPill
          size="xs"
          value={device}
          onChange={onChangeDevice}
          options={[
            { value: 'desktop', label: t('proto.deviceDesktop'), icon: <Monitor className="h-3 w-3" /> },
            { value: 'tablet', label: t('proto.deviceTablet'), icon: <Tablet className="h-3 w-3" /> },
            { value: 'mobile', label: t('proto.deviceMobile'), icon: <Smartphone className="h-3 w-3" /> },
          ]}
        />

        <SegmentedPill
          size="xs"
          value={previewState}
          onChange={onChangePreviewState}
          options={[
            { value: 'default', label: t('proto.stateDefault') },
            { value: 'loading', label: t('proto.stateLoading') },
            { value: 'empty', label: t('proto.stateEmpty') },
            { value: 'error', label: t('proto.stateError') },
          ]}
        />

        <CustomSelect
          dataTestId="proto-workbench-ds-select"
          variant="compact"
          value={activeDs?.id ?? ''}
          onChange={onSwitchDesignSystem}
          className="w-40"
          options={designSystems.map((ds) => ({
            value: ds.id,
            label: ds.name,
            badge: ds.tokens?.color_mode,
          }))}
        />

        <Button size="xs" variant={pinMode ? 'primary' : 'secondary'} data-testid="proto-pin-mode-btn" onClick={onTogglePinMode}>
          <MapPin className="h-3 w-3" />
          <span>{t('proto.pinMode')}</span>
        </Button>

        <Button size="xs" variant={playMode ? 'primary' : 'secondary'} data-testid="proto-play-mode-btn" onClick={onTogglePlayMode}>
          {playMode ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3" />}
          <span>{playMode ? t('proto.exitPlay') : t('proto.playMode')}</span>
        </Button>

        <Button size="xs" variant="secondary" loading={syncPending} onClick={onSyncCanvas}>
          <GitBranch className="h-3 w-3" />
          <span className="hidden lg:inline">{t('proto.syncCanvas')}</span>
        </Button>

        <Button size="xs" variant="secondary" loading={distillPending} onClick={onDistill}>
          <BookMarked className="h-3 w-3" />
          <span className="hidden lg:inline">{t('proto.distill')}</span>
        </Button>

        <Button size="xs" variant="primary" data-testid="proto-handoff-btn" onClick={onOpenHandoff}>
          <FileCode2 className="h-3 w-3" />
          <span>{t('proto.handoff')}</span>
        </Button>
      </div>
    </header>
  )
}
