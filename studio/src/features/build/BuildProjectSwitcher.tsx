import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, FolderKanban, Plus, Search, X } from 'lucide-react'
import type { CreatorProjectDTO, ProjectStage } from '../../api/types.gen'
import { Badge, type BadgeTone } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'

const STAGE_TONES: Record<ProjectStage, BadgeTone> = {
  idea: 'neutral',
  building: 'signal',
  realized: 'ok',
  monetized: 'star',
}

export interface BuildProjectSwitcherProps {
  projects: CreatorProjectDTO[]
  activeId?: string
  readOnly?: boolean
  open?: boolean
  onOpenChange?: (next: boolean) => void
  creating?: boolean
  onCreatingChange?: (next: boolean) => void
  onSelectProject: (projectId: string) => void
  onCreateProject: (title: string, summary: string) => Promise<void>
}

export function BuildProjectSwitcher({
  projects,
  activeId,
  readOnly = false,
  open: controlledOpen,
  onOpenChange,
  creating: controlledCreating,
  onCreatingChange,
  onSelectProject,
  onCreateProject,
}: BuildProjectSwitcherProps) {
  const { t } = useI18n()
  const { ct } = useCraftT()
  const rootRef = useRef<HTMLDivElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)

  const [internalOpen, setInternalOpen] = useState(false)
  const [internalCreating, setInternalCreating] = useState(false)
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number }>({ top: 56, left: 24 })
  const [search, setSearch] = useState('')
  const [stageFilter, setStageFilter] = useState<'all' | ProjectStage>('all')
  const [newTitle, setNewTitle] = useState('')
  const [newSummary, setNewSummary] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const open = controlledOpen ?? internalOpen
  const onOpenChangeRef = useRef(onOpenChange)
  useEffect(() => {
    onOpenChangeRef.current = onOpenChange
  }, [onOpenChange])

  const setOpen = (next: boolean) => {
    setInternalOpen(next)
    onOpenChange?.(next)
  }

  const creating = controlledCreating ?? internalCreating
  const setCreating = (next: boolean) => {
    setInternalCreating(next)
    onCreatingChange?.(next)
  }

  useLayoutEffect(() => {
    if (!open || typeof window === 'undefined') return
    const updatePos = () => {
      const rect = rootRef.current?.getBoundingClientRect()
      if (!rect) return
      const width = window.innerWidth >= 640 ? 390 : 340
      const clampedW = Math.min(width, Math.max(220, window.innerWidth - 24))
      const left = Math.max(12, Math.min(rect.left, window.innerWidth - clampedW - 12))
      const top = Math.min(rect.bottom + 8, Math.max(12, window.innerHeight - 160))
      setPopoverPos({ top, left })
    }
    updatePos()
    window.addEventListener('resize', updatePos)
    window.addEventListener('scroll', updatePos, true)
    return () => {
      window.removeEventListener('resize', updatePos)
      window.removeEventListener('scroll', updatePos, true)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (!rootRef.current?.contains(target) && !popoverRef.current?.contains(target)) {
        setInternalOpen(false)
        onOpenChangeRef.current?.(false)
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setInternalOpen(false)
        onOpenChangeRef.current?.(false)
      }
    }
    document.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeId) ?? projects[0],
    [projects, activeId],
  )

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return projects.filter((prj) => {
      if (stageFilter !== 'all' && prj.stage !== stageFilter) return false
      if (!q) return true
      return (
        prj.title.toLowerCase().includes(q) ||
        prj.summary.toLowerCase().includes(q) ||
        prj.slug.toLowerCase().includes(q)
      )
    })
  }, [projects, search, stageFilter])

  const stageOptions = useMemo(
    () =>
      (
        [
          { value: 'all', label: t('common.all'), testId: 'build-stage-filter-all' },
          { value: 'idea', label: t('stage.idea'), testId: 'build-stage-filter-idea' },
          { value: 'building', label: t('stage.building'), testId: 'build-stage-filter-building' },
          { value: 'realized', label: t('stage.realized'), testId: 'build-stage-filter-realized' },
          { value: 'monetized', label: t('stage.monetized'), testId: 'build-stage-filter-monetized' },
        ] as const
      ),
    [t],
  )

  const handleSubmitCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    const cleanTitle = newTitle.trim()
    if (!cleanTitle || submitting) return
    setSubmitting(true)
    try {
      await onCreateProject(cleanTitle, newSummary.trim())
      setNewTitle('')
      setNewSummary('')
      setCreating(false)
      setOpen(false)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div ref={rootRef} className="relative w-full min-w-0">
      {/* The trigger always fills — never exceeds — its slot: on phones that is the `min-w-0 flex-1`
          cell, from `md` up the header's `md:max-w-[168px]` lead. The old `md:w-auto md:max-w-[300px]`
          let it grow to its content (~205px at 1440px) and slide under the stage pill. */}
      <button
        type="button"
        data-testid="build-project-switcher-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={ct('build.switcherAria')}
        onClick={() => setOpen(!open)}
        className="inline-flex h-9 w-full min-w-0 max-w-full items-center gap-2 overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--bg-surface)] px-3 text-left shadow-xs transition-transform duration-[var(--dur-micro)] ease-[var(--ease-spring)] hover:border-[var(--line-strong)] hover:bg-[var(--bg-hover)] active:scale-[0.99] cursor-pointer md:px-2.5"
      >
        <FolderKanban className="h-3.5 w-3.5 shrink-0 text-[var(--ink-2)]" />
        <span className="min-w-0 flex-1 truncate text-xs font-semibold text-[var(--ink)]">
          {activeProject ? activeProject.title : t('build.newProject')}
        </span>
        {/* The 168px header slot has no room for these two, and the stage already has its own pill
            right next to the switcher — they only show on phones, where the slot is the full row. */}
        {activeProject && (
          <Badge tone={STAGE_TONES[activeProject.stage]} className="shrink-0 md:hidden">
            {t(`stage.${activeProject.stage}` as const)}
          </Badge>
        )}
        <span className="shrink-0 rounded-full bg-[var(--bg-well)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--ink-3)] md:hidden">
          {projects.length}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[var(--ink-3)] transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open &&
        (typeof document !== 'undefined' ? (
          createPortal(
            <div
              ref={popoverRef}
              role="dialog"
              aria-label={ct('build.switcherAria')}
              data-testid="build-project-switcher-popover"
              style={{ top: popoverPos.top, left: popoverPos.left }}
              className="weft-glass-float fixed z-50 w-[340px] max-w-[calc(100vw-24px)] rounded-[16px] p-3 sm:w-[390px]"
            >
              {/* Search + New Project Toggle */}
              <div className="mb-2.5 flex items-center gap-2">
                <div className="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-[10px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 focus-within:border-[var(--line-strong)]">
                  <Search className="h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]" />
                  <input
                    data-testid="build-switcher-search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={ct('build.switcherSearch')}
                    className="min-w-0 flex-1 bg-transparent text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
                  />
                  {search && (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => setSearch('')}
                      className="text-[var(--ink-3)] hover:text-[var(--ink)] cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
                {!readOnly && (
                  <Button
                    size="sm"
                    variant={creating ? 'secondary' : 'primary'}
                    data-testid="build-switcher-new-btn"
                    onClick={() => setCreating(!creating)}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t('build.newProject')}</span>
                  </Button>
                )}
              </div>

              {/* Stage Segmented Filter */}
              <div className="mb-2.5 overflow-x-auto pb-0.5">
                <SegmentedPill
                  size="xs"
                  value={stageFilter}
                  onChange={setStageFilter}
                  options={stageOptions}
                  ariaLabel={t('build.title')}
                />
              </div>

              {/* Inline Create Form */}
              {creating && !readOnly && (
                <form
                  data-testid="build-switcher-create-form"
                  onSubmit={(e) => void handleSubmitCreate(e)}
                  className="mb-2.5 space-y-2 rounded-[12px] border border-[var(--line)] bg-[var(--bg-surface)] p-2.5"
                >
                  <input
                    autoFocus
                    required
                    data-testid="build-switcher-new-title"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder={t('build.projectTitlePlaceholder')}
                    className="h-8 w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
                  />
                  <input
                    data-testid="build-switcher-new-summary"
                    value={newSummary}
                    onChange={(e) => setNewSummary(e.target.value)}
                    placeholder={t('build.projectSummaryPlaceholder')}
                    className="h-7 w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5 text-[11px] text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
                  />
                  <div className="flex justify-end gap-1.5">
                    <Button size="xs" variant="ghost" onClick={() => setCreating(false)}>
                      {t('common.cancel')}
                    </Button>
                    <Button size="xs" type="submit" variant="primary" disabled={submitting}>
                      {t('common.create')}
                    </Button>
                  </div>
                </form>
              )}

              {/* Project Card List */}
              <div className="max-h-[280px] space-y-1.5 overflow-y-auto pr-0.5">
                {filtered.length === 0 ? (
                  <div className="rounded-[var(--radius-control)] bg-[var(--bg-well)] px-4 py-6 text-center text-xs text-[var(--ink-3)]">
                    {projects.length === 0 ? t('build.emptyList') : ct('build.switcherEmpty')}
                  </div>
                ) : (
                  filtered.map((prj) => {
                    const selected = prj.id === activeProject?.id
                    return (
                      <button
                        key={prj.id}
                        type="button"
                        data-testid={`build-switcher-item-${prj.id}`}
                        onClick={() => {
                          onSelectProject(prj.id)
                          setOpen(false)
                        }}
                        className={`flex w-full items-start justify-between gap-2 rounded-[11px] border px-3 py-2.5 text-left weft-entry cursor-pointer ${
                          selected
                            ? 'border-[var(--line-strong)] bg-[var(--bg-surface)] shadow-xs'
                            : 'border-transparent bg-transparent hover:border-[var(--line)] hover:bg-[var(--bg-surface)]/80'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-xs font-semibold text-[var(--ink)]">
                              {prj.title}
                            </span>
                            {selected && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--ok)]" />}
                          </div>
                          {prj.summary && (
                            <p className="mt-0.5 line-clamp-1 text-[11px] text-[var(--ink-2)]">
                              {prj.summary}
                            </p>
                          )}
                        </div>
                        <Badge tone={STAGE_TONES[prj.stage]} className="shrink-0">
                          {t(`stage.${prj.stage}` as const)}
                        </Badge>
                      </button>
                    )
                  })
                )}
              </div>
            </div>,
            document.body,
          )
        ) : null)}
    </div>
  )
}
