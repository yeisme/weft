import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search } from 'lucide-react'
import { Modal } from '../components/ui/Modal'
import { useI18n } from '../i18n'
import { useUIStore } from '../state/ui'
import { buildLibraryUrl } from './router'

interface CommandItem {
  id: string
  label: string
  hint?: string
  run: () => void
}

export function CommandPalette() {
  const { t, toggleLocale } = useI18n()
  const navigate = useNavigate()
  const open = useUIStore((s) => s.commandPaletteOpen)
  const setOpen = useUIStore((s) => s.setCommandPaletteOpen)
  const openCaptureModal = useUIStore((s) => s.openCaptureModal)
  const openAiDock = useUIStore((s) => s.openAiDock)
  const toggleTheme = useUIStore((s) => s.toggleTheme)
  const [search, setSearch] = useState('')

  const commands = useMemo<CommandItem[]>(
    () => [
      { id: 'all', label: t('nav.all'), hint: '/library', run: () => navigate('/library') },
      { id: 'sparks', label: t('nav.sparks'), hint: 'stage:spark', run: () => navigate(buildLibraryUrl({ q: 'stage:spark' })) },
      { id: 'untagged', label: t('tags.untagged'), hint: '-has:tag', run: () => navigate(buildLibraryUrl({ q: '-has:tag' })) },
      { id: 'high', label: 'High Rated (4+)', hint: 'rating:>=4', run: () => navigate(buildLibraryUrl({ q: 'rating:>=4' })) },
      { id: 'tags', label: t('nav.tags'), hint: '/tags', run: () => navigate('/tags') },
      { id: 'build', label: t('nav.build'), hint: '/build', run: () => navigate('/build') },
      { id: 'monetize', label: t('nav.monetize'), hint: '/monetize', run: () => navigate('/monetize') },
      { id: 'insights', label: t('nav.insights'), hint: '/insights', run: () => navigate('/insights') },
      { id: 'ai', label: t('nav.aiMcp'), hint: '/ai', run: () => navigate('/ai') },
      { id: 'capture-local', label: `${t('capture.title')} · ${t('capture.tabLocal')}`, hint: '⌘N', run: () => openCaptureModal('local') },
      { id: 'capture-url', label: `${t('capture.title')} · ${t('capture.tabUrl')}`, run: () => openCaptureModal('url') },
      { id: 'capture-thought', label: `${t('capture.title')} · ${t('capture.tabThought')}`, run: () => openCaptureModal('thought') },
      { id: 'ai-dock', label: t('shortcuts.aiDock'), hint: '⌘J', run: () => openAiDock() },
      { id: 'theme', label: t('nav.toggleTheme'), run: () => toggleTheme() },
      { id: 'lang', label: t('nav.switchLanguage'), run: () => toggleLocale() },
    ],
    [navigate, openAiDock, openCaptureModal, t, toggleLocale, toggleTheme],
  )

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return commands
    return commands.filter(
      (c) => c.label.toLowerCase().includes(q) || (c.hint ?? '').toLowerCase().includes(q),
    )
  }, [commands, search])

  return (
    <Modal open={open} onClose={() => setOpen(false)} title={t('shortcuts.palette')} widthClass="max-w-md">
      <div className="mb-2 flex items-center gap-2 rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5 py-1.5">
        <Search className="h-3.5 w-3.5 text-[var(--ink-3)]" />
        <input
          autoFocus
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('palette.placeholder')}
          className="min-w-0 flex-1 bg-transparent text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
        />
      </div>
      <div className="max-h-72 space-y-0.5 overflow-y-auto">
        {filtered.length === 0 ? (
          <div className="py-6 text-center text-xs text-[var(--ink-3)]">{t('palette.empty')}</div>
        ) : (
          filtered.map((cmd) => (
            <button
              key={cmd.id}
              type="button"
              onClick={() => {
                setOpen(false)
                setSearch('')
                cmd.run()
              }}
              className="flex w-full items-center justify-between rounded-[5px] px-2.5 py-1.5 text-left text-xs text-[var(--ink)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <span>{cmd.label}</span>
              {cmd.hint && <span className="font-mono text-[10px] text-[var(--ink-3)]">{cmd.hint}</span>}
            </button>
          ))
        )}
      </div>
    </Modal>
  )
}
