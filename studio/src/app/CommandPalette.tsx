import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  CheckCircle2,
  Clapperboard,
  Compass,
  Copy,
  Database,
  FileCode2,
  Hammer,
  Images,
  Keyboard,
  Languages,
  LayoutDashboard,
  Moon,
  Search,
  Sun,
  Workflow,
} from 'lucide-react'
import { createJob } from '../api/endpoints/jobs'
import { formatPromptRepoRef, listSolutions } from '../api/endpoints/solutions'
import type { RepoDTO, SolutionSummaryDTO } from '../api/types.gen'
import { host } from '../host'
import { useI18n, type StudioLocale } from '../i18n'
import { queryKeys } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import {
  buildDesignerUrl,
  buildDramaUrl,
  buildOverviewUrl,
  buildRecipesUrl,
  buildReposUrl,
  buildTemplatesUrl,
  buildVaultUrl,
} from './router'

interface CommandPaletteProps {
  activeRepoId?: string
  repos: RepoDTO[]
  onSelectRepo: (repoId: string) => void
}

interface PaletteItem {
  id: string
  group: string
  label: string
  subtitle?: string
  badge?: string
  icon: typeof Search
  onSelect: () => void | Promise<void>
}

function getDisplayTitle(sol: SolutionSummaryDTO, locale: StudioLocale): string {
  if (locale === 'zh-CN') {
    return sol.locales?.['zh-CN']?.title || sol.locales?.en?.title || sol.key.id
  }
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
  const { locale, toggleLocale, t } = useI18n()
  const isZh = locale === 'zh-CN'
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
    const grpAction = isZh ? '快捷操作' : 'Actions'
    const grpRecipe = isZh ? '创作配方' : 'Recipes'
    const grpRepo = isZh ? '创意仓库' : 'Repositories'

    const triggerRepoJob = async (kind: 'validate' | 'build') => {
      if (!activeRepoId) return
      setOpen(false)
      try {
        const job = await createJob(activeRepoId, { kind })
        upsertJob(job)
        setJobsDrawerOpen(true)
        pushToast({
          tone: 'info',
          title: isZh ? `已启动 ${kind === 'validate' ? '校验' : '构建'} 任务` : `Started ${kind} job`,
          description: job.id,
        })
      } catch (err) {
        pushToast({
          tone: 'error',
          title: isZh ? '任务启动失败' : `Failed to start ${kind}`,
          description: err instanceof Error ? err.message : String(err),
        })
      }
    }

    const actions: PaletteItem[] = [
      { id: 'act-overview', group: grpAction, label: t('nav.overview'), subtitle: isZh ? '制片总控 KPI、五阶段覆盖与暗房色域分析' : 'Production KPIs, 5-stage coverage & darkroom spectrum', icon: LayoutDashboard, onSelect: () => { setOpen(false); navigate(buildOverviewUrl({ repo: activeRepoId })) } },
      { id: 'act-drama', group: grpAction, label: t('nav.drama'), subtitle: isZh ? '五阶段 AI 做剧编排、角色视觉锁与七大引擎导出' : '5-stage AI drama composer, visual lock & multi-model export', icon: Clapperboard, onSelect: () => { setOpen(false); navigate(buildDramaUrl()) } },
      { id: 'act-templates', group: grpAction, label: t('nav.templates'), subtitle: isZh ? '本地配方、远程 Pro 市场源与 .weftpack 套件包' : 'Local recipes, remote Pro market & .weftpack bundles', icon: Compass, onSelect: () => { setOpen(false); navigate(buildTemplatesUrl({ repo: activeRepoId })) } },
      { id: 'act-vault', group: grpAction, label: t('nav.vault'), subtitle: isZh ? '全画幅暗房瀑布流与色板筛选' : 'Full-bleed visual darkroom waterfall & palette search', icon: Images, onSelect: () => { setOpen(false); navigate(buildVaultUrl()) } },
      { id: 'act-recipes', group: grpAction, label: t('nav.recipes'), subtitle: isZh ? '查看导演工作流管线与一致性校验' : 'Inspect director pipeline flow & conformance', icon: Workflow, onSelect: () => { setOpen(false); navigate(buildRecipesUrl({ repo: activeRepoId })) } },
      { id: 'act-repos', group: grpAction, label: t('nav.repos'), icon: Database, onSelect: () => { setOpen(false); navigate(buildReposUrl()) } },
      { id: 'act-validate', group: grpAction, label: isZh ? '校验当前仓库目录' : 'Validate Active Repository Catalog', subtitle: activeRepoId ?? undefined, icon: CheckCircle2, onSelect: () => triggerRepoJob('validate') },
      { id: 'act-build', group: grpAction, label: isZh ? '重建仓库目录索引' : 'Build Repository Catalog', subtitle: activeRepoId ?? undefined, icon: Hammer, onSelect: () => triggerRepoJob('build') },
      { id: 'act-theme', group: grpAction, label: theme === 'darkroom' ? t('theme.switchToLight') : t('theme.switchToDarkroom'), icon: theme === 'darkroom' ? Sun : Moon, onSelect: () => { toggleTheme(); setOpen(false) } },
      { id: 'act-lang', group: grpAction, label: isZh ? 'Switch Language to English (EN)' : '切换界面语言为简体中文', icon: Languages, onSelect: () => { toggleLocale(); setOpen(false) } },
      { id: 'act-shortcuts', group: grpAction, label: t('shortcuts.title'), icon: Keyboard, onSelect: () => { setOpen(false); setShortcutsOpen(true) } },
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
        group: grpRecipe,
        label: getDisplayTitle(sol, locale),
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
              mode: 'compose',
            }),
          )
        },
      })
      if (needle.includes('copy') || needle.includes('ref') || needle.length >= 2) {
        list.push({
          id: `sol-copy-${sol.key.package}-${sol.key.id}`,
          group: grpRecipe,
          label: `${t('library.copyRef')}: ${sol.key.package}/${sol.key.id}`,
          subtitle: ref,
          badge: isZh ? '复制' : 'copy',
          icon: Copy,
          onSelect: async () => {
            await host.copyText(ref)
            pushToast({ tone: 'success', title: t('designer.copied'), description: ref })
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
          group: grpRepo,
          label: `${isZh ? '切换仓库' : 'Switch repo'}: ${repo.display_label}`,
          subtitle: repo.id,
          badge: repo.id === activeRepoId ? (isZh ? '当前' : 'active') : undefined,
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
    isZh,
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
    t,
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
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 px-4 pt-[12vh] backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setOpen(false)
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('topbar.command')}
        className="weft-glass weft-float w-full max-w-xl overflow-hidden rounded-3xl"
      >
        <div className="flex items-center gap-3 px-5 py-4">
          <Search className="h-4 w-4 text-[var(--text-muted)]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setSelectedIndex(0)
            }}
            onKeyDown={handleKeyDown}
            placeholder={
              isZh
                ? '搜索创作配方、复制引用、切换仓库或执行快捷操作…'
                : 'Search recipes, copy refs, switch repos, or run actions…'
            }
            className="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          <kbd className="rounded-full bg-[var(--bg-well)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
            ESC
          </kbd>
        </div>

        <div className="max-h-[55vh] overflow-y-auto px-2.5 pb-3">
          {items.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-muted)]">
              {isZh ? '未找到匹配的配方或操作。' : 'No matching recipes or actions.'}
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
                  className={`flex w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/65'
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
                    <span className="rounded-full bg-[var(--bg-well)] px-2 py-0.5 text-[10px] text-[var(--text-secondary)]">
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
