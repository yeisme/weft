import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  Command,
  FileText,
  FolderSearch,
  Hammer,
  Image as ImageIcon,
  Music,
  Search,
  Tag,
} from 'lucide-react'
import { audioLibraryQuery } from '../api/endpoints/audio'
import { listProjects } from '../api/endpoints/projects'
import { getVaultFacets, listAssets, listCollections } from '../api/endpoints/vault'
import { formatActionError } from '../api/errorMessage'
import { Modal } from '../components/ui/Modal'
import { host } from '../host'
import { useI18n } from '../i18n'
import { useShellT } from '../i18n/m18ShellCopy'
import { useAudioPlayerStore } from '../state/audioPlayerStore'
import { queryKeys } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import { buildCommandItems, type CommandItem, type PaletteSection } from './commandPaletteItems'
import { CommandPalettePreview } from './CommandPalettePreview'

export function CommandPalette() {
  const { t, toggleLocale } = useI18n()
  const st = useShellT()
  const navigate = useNavigate()
  const listboxId = useId()
  const open = useUIStore((s) => s.commandPaletteOpen)
  const setOpen = useUIStore((s) => s.setCommandPaletteOpen)
  const openCaptureModal = useUIStore((s) => s.openCaptureModal)
  const openAiDock = useUIStore((s) => s.openAiDock)
  const setTheme = useUIStore((s) => s.setTheme)
  const setSelectedAssetId = useUIStore((s) => s.setSelectedAssetId)
  const pushToast = useUIStore((s) => s.pushToast)
  const playTrack = useAudioPlayerStore((s) => s.playTrack)

  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const id = setTimeout(() => setDebounced(search.trim()), 120)
    return () => clearTimeout(id)
  }, [search])

  const assetsQuery = useQuery({
    queryKey: queryKeys.vaultAssets({ q: debounced, limit: 6 }),
    queryFn: ({ signal }) => listAssets({ q: debounced, limit: 6 }, signal),
    enabled: open && debounced.length > 0,
    staleTime: 10_000,
    retry: false,
  })
  const audioQuery = useQuery({ ...audioLibraryQuery, enabled: open, retry: false })
  const projectsQuery = useQuery({
    queryKey: queryKeys.projectsAll,
    queryFn: ({ signal }) => listProjects(undefined, signal),
    enabled: open,
    staleTime: 20_000,
    retry: false,
  })
  const collectionsQuery = useQuery({
    queryKey: queryKeys.vaultCollectionsAll,
    queryFn: ({ signal }) => listCollections(undefined, signal),
    enabled: open,
    staleTime: 20_000,
    retry: false,
  })
  const facetsQuery = useQuery({
    queryKey: queryKeys.vaultFacets,
    queryFn: ({ signal }) => getVaultFacets(signal),
    enabled: open,
    staleTime: 15_000,
    retry: false,
  })

  const items = useMemo(
    () =>
      buildCommandItems({
        search,
        debounced,
        assets: assetsQuery.data?.items ?? [],
        tracks: audioQuery.data?.tracks ?? [],
        projects: projectsQuery.data?.items ?? [],
        collections: collectionsQuery.data?.items ?? [],
        facets: facetsQuery.data,
        t,
        navigate,
        setSelectedAssetId,
        playTrack,
        openCaptureModal,
        openAiDock,
        setTheme,
        toggleLocale,
      }),
    [
      assetsQuery.data?.items,
      audioQuery.data?.tracks,
      collectionsQuery.data?.items,
      debounced,
      facetsQuery.data,
      navigate,
      openAiDock,
      openCaptureModal,
      playTrack,
      projectsQuery.data?.items,
      search,
      setSelectedAssetId,
      setTheme,
      t,
      toggleLocale,
    ],
  )

  const clampedIndex = items.length === 0 ? 0 : Math.min(activeIndex, items.length - 1)
  const activeItem = items[clampedIndex]
  const hasQueryError = [
    assetsQuery.isError && debounced.length > 0,
    audioQuery.isError,
    projectsQuery.isError,
    collectionsQuery.isError,
    facetsQuery.isError,
  ].some(Boolean)

  const retryQueries = () => {
    void Promise.all([
      ...(debounced.length > 0 ? [assetsQuery.refetch()] : []),
      audioQuery.refetch(),
      projectsQuery.refetch(),
      collectionsQuery.refetch(),
      facetsQuery.refetch(),
    ])
  }

  const runItem = (item?: CommandItem, primary = false) => {
    if (!item) return
    setOpen(false)
    setSearch('')
    setActiveIndex(0)
    if (primary && item.primaryRun) item.primaryRun()
    else item.run()
  }

  const copyRef = (item?: CommandItem) => {
    const val = item?.copyRef ?? item?.hint
    if (!val) return
    void host.copyText(val).then(
      () =>
        pushToast({
          tone: 'success',
          title: st('paletteCopiedRef', { value: val }),
        }),
      (err) => pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) }),
    )
  }

  const sectionLabel = (sec: PaletteSection) => {
    if (sec === 'assets') return t('palette.sectionAssets')
    if (sec === 'tracks') return st('paletteTracksGroup')
    if (sec === 'projects') return t('palette.sectionProjects')
    if (sec === 'smartFolders') return t('palette.sectionSmartFolders')
    if (sec === 'tags') return t('palette.sectionTags')
    return t('palette.sectionActions')
  }

  const renderIcon = (kind: CommandItem['icon']) => {
    const cls = 'h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]'
    if (kind === 'asset-img') return <ImageIcon className={cls} />
    if (kind === 'asset-doc') return <FileText className={cls} />
    if (kind === 'track') return <Music className={cls} />
    if (kind === 'project') return <Hammer className={cls} />
    if (kind === 'smart') return <FolderSearch className={cls} />
    if (kind === 'tag') return <Tag className={cls} />
    return <Command className={cls} />
  }

  return (
    <Modal
      open={open}
      onClose={() => setOpen(false)}
      title={t('shortcuts.palette')}
      widthClass="max-w-[640px]"
    >
      <div
        data-testid="command-palette"
        className="at-well mb-3 flex items-center gap-2 rounded-[var(--radius-control,10px)] border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5 py-1.5 focus-within:border-[var(--line-strong)]"
      >
        <Search className="h-3.5 w-3.5 text-[var(--ink-3)]" />
        <input
          autoFocus
          role="combobox"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-activedescendant={activeItem ? `palette-opt-${activeItem.id}` : undefined}
          data-testid="command-palette-input"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setActiveIndex(0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setActiveIndex((i) => (items.length ? (i + 1) % items.length : 0))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setActiveIndex((i) => (items.length ? (i - 1 + items.length) % items.length : 0))
            } else if (e.key === 'Enter') {
              e.preventDefault()
              runItem(activeItem, e.metaKey || e.ctrlKey)
            } else if (e.altKey && e.key.toLowerCase() === 'c') {
              e.preventDefault()
              copyRef(activeItem)
            }
          }}
          placeholder={t('palette.placeholder')}
          className="min-w-0 flex-1 bg-transparent text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
        />
        <kbd className="weft-kbd">esc</kbd>
      </div>

      {hasQueryError && (
        <div
          data-testid="command-palette-query-error"
          role="status"
          className="mb-3 flex items-center gap-2 rounded-[var(--radius-control,10px)] border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-left text-[11px] text-[var(--danger)]"
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0 flex-1">{t('palette.dataUnavailable')}</span>
          <button
            type="button"
            className="font-medium underline underline-offset-2 hover:no-underline cursor-pointer"
            onClick={retryQueries}
          >
            {t('palette.retryData')}
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-[1.15fr_0.85fr]">
        <div
          ref={listRef}
          id={listboxId}
          role="listbox"
          className="max-h-80 space-y-0.5 overflow-y-auto pr-1"
        >
          {items.length === 0 ? (
            <div className="py-6 text-center text-xs text-[var(--ink-3)]">
              {t('palette.empty')}
            </div>
          ) : (
            items.map((cmd, idx) => {
              const showHeader = idx === 0 || items[idx - 1].section !== cmd.section
              const active = idx === clampedIndex
              return (
                <div key={cmd.id}>
                  {showHeader && (
                    <div className="px-2 pb-0.5 pt-2 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-3)] first:pt-0.5">
                      {sectionLabel(cmd.section)}
                    </div>
                  )}
                  <button
                    id={`palette-opt-${cmd.id}`}
                    type="button"
                    role="option"
                    aria-selected={active}
                    data-testid={`palette-item-${cmd.id}`}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => runItem(cmd)}
                    className={`flex w-full items-center justify-between gap-2 rounded-[var(--radius-chip,6px)] px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--signal-bg)] font-medium text-[var(--ink)]'
                        : 'text-[var(--ink)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      {renderIcon(cmd.icon)}
                      <span className="truncate">{cmd.label}</span>
                    </span>
                    {cmd.hint && (
                      <span className="max-w-[40%] shrink-0 truncate font-mono text-[10px] text-[var(--ink-3)]">
                        {cmd.hint}
                      </span>
                    )}
                  </button>
                </div>
              )
            })
          )}
        </div>

        <div className="hidden rounded-[var(--radius-card,14px)] border border-[var(--line)] bg-[var(--bg-surface)] md:block">
          <CommandPalettePreview item={activeItem} />
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-[var(--line)] pt-2.5 text-[11px] text-[var(--ink-3)]">
        <span className="inline-flex items-center gap-1">
          <kbd className="weft-kbd">↵</kbd>
          <span>{st('paletteHintOpen')}</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <kbd className="weft-kbd">⌘↵</kbd>
          <span>{st('paletteHintPrimary')}</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <kbd className="weft-kbd">⌥C</kbd>
          <span>{st('paletteHintCopyRef')}</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <kbd className="weft-kbd">↑↓</kbd>
          <span>{st('paletteHintNavigate')}</span>
        </span>
      </div>
    </Modal>
  )
}
