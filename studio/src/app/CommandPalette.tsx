import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  CheckCircle2,
  Copy,
  Database,
  FileCode2,
  Hammer,
  Images,
  Keyboard,
  Languages,
  Library,
  Moon,
  Search,
  Sun,
  Workflow,
} from 'lucide-react'
import { createJob } from '../api/endpoints/jobs'
import { formatPromptRepoRef, listSolutions } from '../api/endpoints/solutions'
import type { RepoDTO, SolutionSummaryDTO } from '../api/types.gen'
import { host } from '../host'
import { useI18n } from '../i18n'
import { queryKeys } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import {
  buildDesignerUrl,
  buildLibraryUrl,
  buildRecipesUrl,
  buildReposUrl,
  buildVaultUrl,
} from './router'

interface CommandPaletteProps {
  activeRepoId?: string
  repos: RepoDTO[]
  onSelectRepo: (repoId: string) => void
}

interface PaletteItem {
  id: string
  group: 'Solutions' | 'Repositories' | 'Actions'
  label: string
  subtitle?: string
  badge?: string
  icon: typeof Search
  onSelect: () => void | Promise<void>
}

function getDisplayTitle(sol: SolutionSummaryDTO): string {
  return sol.locales?.en?.title || sol.locales?.['zh-CN']?.title || sol.key.id
}

export function CommandPalette(props: CommandPaletteProps) {
  const open = useUIStore((s) => s.commandPaletteOpen)
  const setOpen = useUIStore((s) => s.setCommandPaletteOpen)

  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen(!useUIStore.getState().commandPaletteOpen)
      }
    }
    window.addEventListener('keydown', onGlobalKey)
    return () => window.removeEventListener('keydown', onGlobalKey)
  }, [setOpen])

  if (!open) return null
  return <CommandPaletteDialog {...props} />
}

function CommandPaletteDialog({ activeRepoId, repos, onSelectRepo }: CommandPaletteProps) {
  const { locale, toggleLocale } = useI18n()
  const setOpen = useUIStore((s) => s.setCommandPaletteOpen)
  const setShortcutsOpen = useUIStore((s) => s.setShortcutsOpen)
  const theme = useUIStore((s) => s.theme)
  const toggleTheme = useUIStore((s) => s.toggleTheme)
  const pushToast = useUIStore((s) => s.pushToast)
  const upsertJob = useUIStore((s) => s.upsertJob)
  const setJobsDrawerOpen = useUIStore((s) => s.setJobsDrawerOpen)

  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [selectedIndex, setSelectedIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  const solutionsQuery = useQuery({
    queryKey: queryKeys.solutions(activeRepoId ?? '', { q: query.trim() || undefined }),
    queryFn: ({ signal }) =>
      listSolutions(activeRepoId!, { q: query.trim() || undefined }, signal),
    enabled: Boolean(activeRepoId),
  })

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const items = useMemo<PaletteItem[]>(() => {
    const list: PaletteItem[] = []
    const needle = query.trim().toLowerCase()

    const triggerRepoJob = async (kind: 'validate' | 'build') => {
      if (!activeRepoId) return
      setOpen(false)
      try {
        const job = await createJob(activeRepoId, { kind })
        upsertJob(job)
        setJobsDrawerOpen(true)
        pushToast({ tone: 'info', title: `Started ${kind} job`, description: `Job ${job.id}` })
      } catch (err) {
        pushToast({
          tone: 'error',
          title: `Failed to start ${kind}`,
          description: err instanceof Error ? err.message : String(err),
        })
      }
    }

    const actions: PaletteItem[] = [
      {
        id: 'act-validate',
        group: 'Actions',
        label: 'Validate Active Repository Catalog',
        subtitle: activeRepoId ? `Run validate job on ${activeRepoId}` : 'Select a repository first',
        icon: CheckCircle2,
        onSelect: () => triggerRepoJob('validate'),
      },
      {
        id: 'act-build',
        group: 'Actions',
        label: 'Build Repository Catalog',
        subtitle: activeRepoId ? `Run catalog build on ${activeRepoId}` : 'Select a repository first',
        icon: Hammer,
        onSelect: () => triggerRepoJob('build'),
      },
      {
        id: 'act-library',
        group: 'Actions',
        label: 'Go to Solution Library',
        icon: Library,
        onSelect: () => { setOpen(false); navigate(buildLibraryUrl({ repo: activeRepoId })) },
      },
      {
        id: 'act-vault',
        group: 'Actions',
        label: 'Open Asset Vault & 9-Slot Board',
        subtitle: 'Inspect RGBA assets, 9-slot QA lights & 6-view contact sheet',
        icon: Images,
        onSelect: () => { setOpen(false); navigate(buildVaultUrl()) },
      },
      {
        id: 'act-recipes',
        group: 'Actions',
        label: 'Inspect Recipe Pipelines',
        subtitle: 'Read-only topological recipe layers, implicit bindings & conformance',
        icon: Workflow,
        onSelect: () => { setOpen(false); navigate(buildRecipesUrl({ repo: activeRepoId })) },
      },
      {
        id: 'act-repos',
        group: 'Actions',
        label: 'Manage Repositories & Sync',
        icon: Database,
        onSelect: () => { setOpen(false); navigate(buildReposUrl()) },
      },
      {
        id: 'act-theme',
        group: 'Actions',
        label: theme === 'darkroom' ? 'Switch to Light Writing Theme' : 'Switch to Darkroom Theme',
        icon: theme === 'darkroom' ? Sun : Moon,
        onSelect: () => { toggleTheme(); setOpen(false) },
      },
      {
        id: 'act-lang',
        group: 'Actions',
        label: locale === 'zh-CN' ? 'Switch Language to English (EN)' : '切换界面语言为简体中文 (zh-CN)',
        icon: Languages,
        onSelect: () => { toggleLocale(); setOpen(false) },
      },
      {
        id: 'act-shortcuts',
        group: 'Actions',
        label: locale === 'zh-CN' ? '查看键盘快捷键 (?)' : 'Show Keyboard Shortcuts (?)',
        icon: Keyboard,
        onSelect: () => { setOpen(false); setShortcutsOpen(true) },
      },
    ]

    for (const sol of solutionsQuery.data?.items.slice(0, 12) ?? []) {
      const ref = formatPromptRepoRef({
        repo: sol.key.repo,
        pkg: sol.key.package,
        id: sol.key.id,
        version: sol.version,
        role: 'main',
        locale: 'en',
      })
      list.push({
        id: `sol-open-${sol.key.package}-${sol.key.id}`,
        group: 'Solutions',
        label: getDisplayTitle(sol),
        subtitle: `${sol.key.package}/${sol.key.id} · v${sol.version}`,
        badge: sol.category,
        icon: FileCode2,
        onSelect: () => {
          setOpen(false)
          navigate(
            buildDesignerUrl({
              repo: sol.key.repo,
              pkg: sol.key.package,
              id: sol.key.id,
              role: 'main',
              mode: 'prompt',
            }),
          )
        },
      })
      if (needle.includes('copy') || needle.includes('ref') || needle.length >= 2) {
        list.push({
          id: `sol-copy-${sol.key.package}-${sol.key.id}`,
          group: 'Solutions',
          label: `Copy ref: ${sol.key.package}/${sol.key.id}`,
          subtitle: ref,
          badge: 'copy',
          icon: Copy,
          onSelect: async () => {
            await host.copyText(ref)
            pushToast({ tone: 'success', title: 'Copied promptrepo:// ref', description: ref })
            setOpen(false)
          },
        })
      }
    }

    for (const repo of repos) {
      if (
        !needle ||
        repo.display_label.toLowerCase().includes(needle) ||
        repo.id.toLowerCase().includes(needle)
      ) {
        list.push({
          id: `repo-${repo.id}`,
          group: 'Repositories',
          label: `Switch repo: ${repo.display_label}`,
          subtitle: repo.id,
          badge: repo.id === activeRepoId ? 'active' : undefined,
          icon: Database,
          onSelect: () => {
            onSelectRepo(repo.id)
            setOpen(false)
          },
        })
      }
    }

    for (const act of actions) {
      if (
        !needle ||
        act.label.toLowerCase().includes(needle) ||
        (act.subtitle && act.subtitle.toLowerCase().includes(needle))
      ) {
        list.push(act)
      }
    }

    return list
  }, [
    activeRepoId,
    locale,
    navigate,
    onSelectRepo,
    pushToast,
    query,
    repos,
    setJobsDrawerOpen,
    setOpen,
    setShortcutsOpen,
    solutionsQuery.data?.items,
    theme,
    toggleLocale,
    toggleTheme,
    upsertJob,
  ])

  const safeSelectedIndex = items.length > 0 ? Math.min(selectedIndex, items.length - 1) : 0

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      setOpen(false)
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setSelectedIndex((i) => (items.length ? (i + 1) % items.length : 0))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setSelectedIndex((i) => (items.length ? (i - 1 + items.length) % items.length : 0))
    } else if (e.key === 'Enter' && items[safeSelectedIndex]) {
      e.preventDefault()
      void items[safeSelectedIndex].onSelect()
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-[12vh] px-4 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setOpen(false)
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command Palette"
        className="w-full max-w-xl overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-panel)] shadow-2xl"
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--border-hairline)] px-4 py-3">
          <Search className="h-4 w-4 text-[var(--text-muted)]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setSelectedIndex(0)
            }}
            onKeyDown={handleKeyDown}
            placeholder="Search solutions, copy promptrepo:// refs, switch repos, run validate/build..."
            className="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          <kbd className="rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
            ESC
          </kbd>
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-2">
          {items.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-muted)]">
              No matching solutions or commands.
            </div>
          ) : (
            items.map((item, idx) => {
              const Icon = item.icon
              const active = idx === safeSelectedIndex
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => void item.onSelect()}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium text-[var(--text-primary)]">
                      {item.label}
                    </div>
                    {item.subtitle && (
                      <div className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                        {item.subtitle}
                      </div>
                    )}
                  </div>
                  {item.badge && (
                    <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]">
                      {item.badge}
                    </span>
                  )}
                  <span className="text-[10px] text-[var(--text-muted)]">{item.group}</span>
                </button>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}
