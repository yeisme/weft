import { useCallback, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, Plus, Search, X } from 'lucide-react'
import type { CreatorProjectDTO, ProjectStage } from '../../api/types.gen'
import { Popover } from '../../components/ui/Popover'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'
import { StageDot } from './BuildHeaderStage'

const STAGES: readonly ProjectStage[] = ['idea', 'building', 'realized', 'monetized']

export interface BuildProjectSwitcherProps {
  projects: CreatorProjectDTO[]
  activeId?: string
  /** The list is held at this button, which must not go away while it is open. */
  onOpenChange?: (open: boolean) => void
  onSelectProject: (projectId: string) => void
  /** Starts a new one. Nothing is offered where nothing can be written. */
  onNew?: () => void
}

/** The name of the open document. It opens the list of all of them, and starts a new one. */
export function BuildProjectSwitcher({ projects, activeId, onOpenChange, onSelectProject, onNew }: BuildProjectSwitcherProps) {
  const { t } = useI18n()
  const { ct } = useCraftT()
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setInner] = useState(false)
  const setOpen = useCallback((next: boolean) => { setInner(next); onOpenChange?.(next) }, [onOpenChange])
  const close = useCallback(() => setOpen(false), [setOpen])
  const current = projects.find((p) => p.id === activeId) ?? projects[0]

  return (
    <div className="w-full min-w-0">
      {/* The trigger fills its slot and never outgrows it: the header decides how wide a name may be. */}
      <button ref={trigger} type="button" data-testid="build-project-switcher-trigger" title={current?.title} aria-haspopup="dialog" aria-expanded={open} aria-label={ct('build.switcherAria')}
        onClick={() => setOpen(!open)} className="weft-tool w-full min-w-0 !justify-start !gap-1 !px-2.5 !text-[var(--ink)]">
        <span className="min-w-0 truncate font-semibold">{current ? current.title : t('build.newProject')}</span>
        <ChevronDown size={14} className="shrink-0 text-[var(--ink-3)]" />
      </button>
      <Popover open={open} anchorRef={trigger} onClose={close} name="build-switcher" label={ct('build.switcherAria')} align="start" width={360} testId="build-project-switcher-popover" className="p-2">
        <DocumentList projects={projects} currentId={current?.id} onPick={(id) => { onSelectProject(id); close() }} onNew={onNew && (() => { close(); onNew() })} />
      </Popover>
    </div>
  )
}

function DocumentList({ projects, currentId, onPick, onNew }: { projects: CreatorProjectDTO[]; currentId?: string; onPick: (id: string) => void; onNew?: () => void }) {
  const { t } = useI18n()
  const { ct } = useCraftT()
  const [search, setSearch] = useState('')
  const [stage, setStage] = useState<'all' | ProjectStage>('all')
  const found = useMemo(() => {
    const words = search.trim().toLowerCase()
    return projects.filter((p) => (stage === 'all' || p.stage === stage) && (!words || [p.title, p.summary, p.slug].some((text) => text.toLowerCase().includes(words))))
  }, [projects, search, stage])

  return (
    <>
      <label className="weft-search">
        <Search size={15} aria-hidden="true" />
        <input autoFocus data-testid="build-switcher-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={ct('build.switcherSearch')} className="weft-bare-input" />
        {search && <button type="button" aria-label={t('common.clear')} onClick={() => setSearch('')} className="weft-icon-btn -mr-2" data-size="sm"><X size={14} /></button>}
      </label>
      <div role="group" aria-label={t('build.title')} className="flex gap-1 overflow-x-auto py-2 [scrollbar-width:none]">
        {(['all', ...STAGES] as const).map((id) => (
          <button key={id} type="button" data-testid={`build-stage-filter-${id}`} aria-pressed={stage === id} onClick={() => setStage(id)} className="weft-chip shrink-0" data-size="sm">
            {id === 'all' ? t('common.all') : t(`stage.${id}` as const)}
          </button>
        ))}
      </div>
      <div className="max-h-[300px] overflow-y-auto">
        {found.length === 0 && <p className="px-2 py-6 text-center text-[13px] text-[var(--ink-3)]">{projects.length === 0 ? t('build.emptyList') : ct('build.switcherEmpty')}</p>}
        {found.map((p) => (
          <button key={p.id} type="button" data-testid={`build-switcher-item-${p.id}`} aria-current={p.id === currentId || undefined} onClick={() => onPick(p.id)} className="weft-menu-row !items-start !py-2">
            <span className="flex h-5 items-center"><StageDot stage={p.stage} /></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{p.title}</span>
              <span className="block truncate text-[12px] leading-[18px] text-[var(--ink-3)]">{[t(`stage.${p.stage}` as const), p.summary].filter(Boolean).join(' · ')}</span>
            </span>
            {p.id === currentId && <Check size={16} className="mt-0.5 !text-[var(--signal)]" />}
          </button>
        ))}
      </div>
      {onNew && (
        <div className="mt-1 border-t border-[var(--line)] pt-1">
          <button type="button" data-testid="build-switcher-new-btn" onClick={onNew} className="weft-menu-row"><Plus size={16} /><span data-testid="build-header-new-project">{t('build.newProject')}</span></button>
        </div>
      )}
    </>
  )
}
