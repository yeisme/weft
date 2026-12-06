import { useMemo } from 'react'
import { Loader2, Package, Plus, Settings2, Share2 } from 'lucide-react'
import type { DramaProjectDTO } from '../../api/types.gen'
import { CreativeIconBadge } from '../../components/icons/CreativeIcon'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { CustomSelect, type CustomSelectOption } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'
import { getGenreLabel } from './dramaConstants'

interface DramaProjectBarProps {
  projects: DramaProjectDTO[]
  activeProject: DramaProjectDTO
  exportingPack: boolean
  writeDisabled: boolean
  onSelectProject: (projectId: string) => void
  onOpenNewProject: () => void
  onOpenEditProject: () => void
  onOpenMultiModelExport: () => void
  onExportPack: () => void
}

export function DramaProjectBar({
  projects,
  activeProject,
  exportingPack,
  writeDisabled,
  onSelectProject,
  onOpenNewProject,
  onOpenEditProject,
  onOpenMultiModelExport,
  onExportPack,
}: DramaProjectBarProps) {
  const { locale, t } = useI18n()

  const projectOptions = useMemo<CustomSelectOption[]>(
    () =>
      projects.map((p) => ({
        value: p.id,
        label: p.title,
        description: getGenreLabel(p.genre, locale),
      })),
    [locale, projects],
  )

  return (
    <header
      data-testid="drama-project-bar"
      className="weft-card flex flex-wrap items-center justify-between gap-4 rounded-3xl px-5 py-4"
    >
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3.5">
        <button
          type="button"
          onClick={onOpenEditProject}
          disabled={writeDisabled}
          title={t('drama.editProjectSettings')}
          className="transition-transform hover:scale-[1.04] active:scale-95 disabled:pointer-events-none cursor-pointer"
        >
          <CreativeIconBadge
            icon={activeProject.icon || 'clapperboard'}
            accent={activeProject.accent_color || 'amber'}
            size="md"
          />
        </button>

        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="truncate text-[22px] font-semibold leading-tight tracking-tight text-[var(--text-primary)]">
              {activeProject.title}
            </h1>
            <Badge tone="amber">{getGenreLabel(activeProject.genre, locale)}</Badge>
          </div>
          {activeProject.summary && (
            <p className="line-clamp-1 max-w-xl text-xs text-[var(--text-secondary)]">
              {activeProject.summary}
            </p>
          )}
        </div>

        {projects.length > 1 && (
          <CustomSelect
            variant="compact"
            value={activeProject.id}
            options={projectOptions}
            onChange={onSelectProject}
            ariaLabel={t('drama.switchProject')}
            dataTestId="drama-project-switcher"
            className="w-48"
          />
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="ghost"
          size="sm"
          disabled={writeDisabled}
          data-testid="drama-new-project-btn"
          onClick={onOpenNewProject}
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{t('drama.newProject')}</span>
        </Button>

        <Button
          variant="ghost"
          size="sm"
          disabled={writeDisabled}
          data-testid="drama-edit-project-btn"
          onClick={onOpenEditProject}
        >
          <Settings2 className="h-3.5 w-3.5" />
          <span>{t('drama.editProject')}</span>
        </Button>

        <Button
          variant="secondary"
          size="sm"
          disabled={writeDisabled || exportingPack}
          data-testid="drama-export-pack-btn"
          onClick={onExportPack}
        >
          {exportingPack ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Package className="h-3.5 w-3.5" />
          )}
          <span>{exportingPack ? t('drama.exportingPack') : t('drama.exportPack')}</span>
        </Button>

        <Button
          variant="primary"
          size="sm"
          data-testid="drama-multi-export-btn"
          onClick={onOpenMultiModelExport}
        >
          <Share2 className="h-3.5 w-3.5" />
          <span>{t('drama.multiModelExport')}</span>
        </Button>
      </div>
    </header>
  )
}
