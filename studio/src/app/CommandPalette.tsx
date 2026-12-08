import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  Command,
  FileText,
  FolderSearch,
  Hammer,
  Image as ImageIcon,
  Search,
  Tag,
} from 'lucide-react'
import { listProjects } from '../api/endpoints/projects'
import {
  formatTagLabel,
  getVaultFacets,
  listAssets,
  listCollections,
} from '../api/endpoints/vault'
import { Modal } from '../components/ui/Modal'
import { localizeSmartFolderName, useI18n } from '../i18n'
import { queryKeys } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import { buildBuildUrl, buildLibraryUrl } from './router'

type PaletteSection = 'assets' | 'projects' | 'smartFolders' | 'tags' | 'actions'

interface CommandItem {
  id: string
  section: PaletteSection
  label: string
  hint?: string
  icon: 'asset-img' | 'asset-doc' | 'project' | 'smart' | 'tag' | 'action'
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
  const setSelectedAssetId = useUIStore((s) => s.setSelectedAssetId)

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
  })

  const projectsQuery = useQuery({
    queryKey: queryKeys.projectsAll,
    queryFn: ({ signal }) => listProjects(undefined, signal),
    enabled: open,
    staleTime: 20_000,
  })

  const collectionsQuery = useQuery({
    queryKey: queryKeys.vaultCollectionsAll,
    queryFn: ({ signal }) => listCollections(undefined, signal),
    enabled: open,
    staleTime: 20_000,
  })

  const facetsQuery = useQuery({
    queryKey: queryKeys.vaultFacets,
    queryFn: ({ signal }) => getVaultFacets(signal),
    enabled: open,
    staleTime: 15_000,
  })

  const items = useMemo<CommandItem[]>(() => {
    const q = search.trim().toLowerCase()
    const out: CommandItem[] = []

    if (debounced.length > 0) {
      for (const asset of assetsQuery.data?.items ?? []) {
        out.push({
          id: `asset:${asset.id}`,
          section: 'assets',
          label: asset.title || asset.id,
          hint: `${t(`stage.${asset.stage}` as const)} · ${(asset.tags ?? [])
            .slice(0, 2)
            .map((tg) => `#${formatTagLabel(tg)}`)
            .join(' ')}`,
          icon: asset.blob?.media_kind === 'image' ? 'asset-img' : 'asset-doc',
          run: () => {
            setSelectedAssetId(asset.id)
            navigate(buildLibraryUrl({ asset: asset.id }))
          },
        })
      }
    }

    const projects = (projectsQuery.data?.items ?? []).filter(
      (p) => !q || p.title.toLowerCase().includes(q) || p.slug.toLowerCase().includes(q),
    )
    for (const p of projects.slice(0, q ? 5 : 3)) {
      out.push({
        id: `prj:${p.id}`,
        section: 'projects',
        label: p.title,
        hint: t(`stage.${p.stage}` as const),
        icon: 'project',
        run: () => navigate(buildBuildUrl(p.id)),
      })
    }

    const smartFolders = (collectionsQuery.data?.items ?? [])
      .filter((c) => c.kind === 'smart' && Boolean(c.query_expr))
      .filter((c) => {
        const localized = localizeSmartFolderName(c, t).toLowerCase()
        return (
          !q ||
          localized.includes(q) ||
          c.name.toLowerCase().includes(q) ||
          (c.query_expr ?? '').toLowerCase().includes(q)
        )
      })
    for (const sf of smartFolders.slice(0, q ? 5 : 3)) {
      out.push({
        id: `sf:${sf.id}`,
        section: 'smartFolders',
        label: localizeSmartFolderName(sf, t),
        hint: sf.query_expr,
        icon: 'smart',
        run: () => navigate(buildLibraryUrl({ q: sf.query_expr })),
      })
    }

    if (q) {
      const tags = (facetsQuery.data?.tags ?? []).filter((tg) =>
        tg.value.toLowerCase().includes(q.replace(/^#/, '')),
      )
      for (const tg of tags.slice(0, 4)) {
        const clean = tg.value.replace(/^tag:/, '')
        out.push({
          id: `tag:${tg.value}`,
          section: 'tags',
          label: `#${clean}`,
          hint: `${tg.count}`,
          icon: 'tag',
          run: () => navigate(buildLibraryUrl({ q: `tag:${clean}` })),
        })
      }
    }

    const actions: CommandItem[] = [
      { id: 'all', section: 'actions', label: t('nav.all'), hint: '/library', icon: 'action', run: () => navigate('/library') },
      { id: 'sparks', section: 'actions', label: t('nav.sparks'), hint: 'stage:spark', icon: 'action', run: () => navigate(buildLibraryUrl({ q: 'stage:spark' })) },
      { id: 'untagged', section: 'actions', label: t('tags.untagged'), hint: '-has:tag', icon: 'action', run: () => navigate(buildLibraryUrl({ q: '-has:tag' })) },
      { id: 'tags', section: 'actions', label: t('nav.tags'), hint: '/tags', icon: 'action', run: () => navigate('/tags') },
      { id: 'tasks', section: 'actions', label: t('nav.tasks'), hint: '/tasks', icon: 'action', run: () => navigate('/tasks') },
      { id: 'topics', section: 'actions', label: t('nav.topics'), hint: '/topics', icon: 'action', run: () => navigate('/topics') },
      { id: 'new-task', section: 'actions', label: t('palette.newTaskAction'), hint: '/tasks?new=1', icon: 'action', run: () => navigate('/tasks?new=1') },
      { id: 'new-topic', section: 'actions', label: t('palette.newTopicAction'), hint: '/topics?new=1', icon: 'action', run: () => navigate('/topics?new=1') },
      { id: 'build', section: 'actions', label: t('nav.build'), hint: '/build', icon: 'action', run: () => navigate('/build') },
      { id: 'monetize', section: 'actions', label: t('nav.monetize'), hint: '/monetize', icon: 'action', run: () => navigate('/monetize') },
      { id: 'cloud-deploy', section: 'actions', label: t('palette.cloudDeployAction'), hint: '/monetize?tab=deploy', icon: 'action', run: () => navigate('/monetize?tab=deploy') },
      { id: 'insights', section: 'actions', label: t('nav.insights'), hint: '/insights', icon: 'action', run: () => navigate('/insights') },
      { id: 'ai', section: 'actions', label: t('nav.aiMcp'), hint: '/ai', icon: 'action', run: () => navigate('/ai') },
      { id: 'capture-local', section: 'actions', label: `${t('capture.title')} · ${t('capture.tabLocal')}`, hint: '⌘N', icon: 'action', run: () => openCaptureModal('local') },
      { id: 'capture-url', section: 'actions', label: `${t('capture.title')} · ${t('capture.tabUrl')}`, icon: 'action', run: () => openCaptureModal('url') },
      { id: 'capture-thought', section: 'actions', label: `${t('capture.title')} · ${t('capture.tabThought')}`, icon: 'action', run: () => openCaptureModal('thought') },
      { id: 'ai-dock', section: 'actions', label: t('shortcuts.aiDock'), hint: '⌘J', icon: 'action', run: () => openAiDock() },
      { id: 'theme', section: 'actions', label: t('nav.toggleTheme'), icon: 'action', run: () => toggleTheme() },
      { id: 'lang', section: 'actions', label: t('nav.switchLanguage'), icon: 'action', run: () => toggleLocale() },
    ]
    for (const act of actions) {
      if (!q || act.label.toLowerCase().includes(q) || (act.hint ?? '').toLowerCase().includes(q)) {
        out.push(act)
      }
    }
    return out
  }, [
    assetsQuery.data?.items,
    collectionsQuery.data?.items,
    debounced.length,
    facetsQuery.data?.tags,
    navigate,
    openAiDock,
    openCaptureModal,
    projectsQuery.data?.items,
    search,
    setSelectedAssetId,
    t,
    toggleLocale,
    toggleTheme,
  ])

  const clampedIndex = items.length === 0 ? 0 : Math.min(activeIndex, items.length - 1)

  const runItem = (item?: CommandItem) => {
    if (!item) return
    setOpen(false)
    setSearch('')
    setActiveIndex(0)
    item.run()
  }

  const sectionLabel = (sec: PaletteSection) => {
    switch (sec) {
      case 'assets':
        return t('palette.sectionAssets')
      case 'projects':
        return t('palette.sectionProjects')
      case 'smartFolders':
        return t('palette.sectionSmartFolders')
      case 'tags':
        return t('palette.sectionTags')
      default:
        return t('palette.sectionActions')
    }
  }

  const renderIcon = (kind: CommandItem['icon']) => {
    switch (kind) {
      case 'asset-img':
        return <ImageIcon className="h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]" />
      case 'asset-doc':
        return <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]" />
      case 'project':
        return <Hammer className="h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]" />
      case 'smart':
        return <FolderSearch className="h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]" />
      case 'tag':
        return <Tag className="h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]" />
      default:
        return <Command className="h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]" />
    }
  }

  return (
    <Modal open={open} onClose={() => setOpen(false)} title={t('shortcuts.palette')} widthClass="max-w-lg">
      <div
        data-testid="command-palette"
        className="mb-2 flex items-center gap-2 rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5 py-1.5 focus-within:border-[var(--line-strong)]"
      >
        <Search className="h-3.5 w-3.5 text-[var(--ink-3)]" />
        <input
          autoFocus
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
              runItem(items[clampedIndex])
            }
          }}
          placeholder={t('palette.placeholder')}
          className="min-w-0 flex-1 bg-transparent text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
        />
      </div>

      <div ref={listRef} className="max-h-80 space-y-0.5 overflow-y-auto">
        {items.length === 0 ? (
          <div className="py-6 text-center text-xs text-[var(--ink-3)]">{t('palette.empty')}</div>
        ) : (
          items.map((cmd, idx) => {
            const showHeader = idx === 0 || items[idx - 1].section !== cmd.section
            const active = idx === clampedIndex
            return (
              <div key={cmd.id}>
                {showHeader && (
                  <div className="px-2 pb-0.5 pt-2 text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)] first:pt-0.5">
                    {sectionLabel(cmd.section)}
                  </div>
                )}
                <button
                  type="button"
                  data-testid={`palette-item-${cmd.id}`}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => runItem(cmd)}
                  className={`flex w-full items-center justify-between gap-2 rounded-[5px] px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--bg-active)] font-medium text-[var(--ink)]'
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

      <div className="mt-2 border-t border-[var(--line)] pt-2 font-mono text-[10px] text-[var(--ink-3)]">
        {t('palette.kbdHint')}
      </div>
    </Modal>
  )
}
