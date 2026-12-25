import { useCallback, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, Plus, Search, X } from 'lucide-react'
import type { CreatorProjectDTO, ProjectStage } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { Popover } from '../../components/ui/Popover'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'
import { StageDot } from './BuildHeaderStage'

const STAGES: readonly ProjectStage[] = ['idea', 'building', 'realized', 'monetized']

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

/** The name of the open document. It opens the list of all of them, and starts a new one. */
export function BuildProjectSwitcher({
  projects, activeId, readOnly = false, open: controlledOpen, onOpenChange, creating: controlledCreating, onCreatingChange, onSelectProject, onCreateProject,
}: BuildProjectSwitcherProps) {
  const { t } = useI18n()
  const { ct } = useCraftT()
  const trigger = useRef<HTMLButtonElement>(null)
  const [innerOpen, setInnerOpen] = useState(false)
  const [innerCreating, setInnerCreating] = useState(false)
  const open = controlledOpen ?? innerOpen
  const creating = controlledCreating ?? innerCreating
  const setOpen = useCallback((next: boolean) => { setInnerOpen(next); onOpenChange?.(next) }, [onOpenChange])
  const setCreating = (next: boolean) => { setInnerCreating(next); onCreatingChange?.(next) }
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
        {creating && !readOnly ? (
          <NewDocument onCancel={() => setCreating(false)} onCreate={async (title, summary) => { await onCreateProject(title, summary); setCreating(false); close() }} />
        ) : (
          <DocumentList projects={projects} currentId={current?.id} onPick={(id) => { onSelectProject(id); close() }} onNew={readOnly ? undefined : () => setCreating(true)} />
        )}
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
          <button type="button" data-testid="build-switcher-new-btn" onClick={onNew} className="weft-menu-row"><Plus size={16} />{t('build.newProject')}</button>
        </div>
      )}
    </>
  )
}

function NewDocument({ onCreate, onCancel }: { onCreate: (title: string, summary: string) => Promise<void>; onCancel: () => void }) {
  const { t } = useI18n()
  const [title, setTitle] = useState('')
  const [summary, setSummary] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim() || busy) return
    setBusy(true)
    // A failure is told by the page; the words stay here so nothing has to be typed twice.
    try { await onCreate(title.trim(), summary.trim()) } catch { setBusy(false) }
  }
  return (
    <form data-testid="build-switcher-create-form" onSubmit={(e) => void submit(e)} className="space-y-2.5 p-1">
      <h3 className="text-[13px] font-semibold text-[var(--ink)]">{t('build.newProject')}</h3>
      <input autoFocus required data-testid="build-switcher-new-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('build.projectTitlePlaceholder')} aria-label={t('build.projectTitlePlaceholder')} className="weft-field h-9 w-full rounded-[var(--radius-control)] px-3 text-[13px]" />
      <input data-testid="build-switcher-new-summary" value={summary} onChange={(e) => setSummary(e.target.value)} placeholder={t('build.projectSummaryPlaceholder')} aria-label={t('build.projectSummaryPlaceholder')} className="weft-field h-9 w-full rounded-[var(--radius-control)] px-3 text-[13px]" />
      <div className="flex justify-end gap-1.5 pt-1">
        <Button size="sm" variant="ghost" onClick={onCancel}>{t('common.cancel')}</Button>
        <Button size="sm" type="submit" variant="primary" loading={busy} disabled={!title.trim()}>{t('common.create')}</Button>
      </div>
    </form>
  )
}
