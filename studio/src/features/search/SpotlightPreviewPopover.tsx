import { useLayoutEffect, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  CheckSquare,
  CornerDownLeft,
  Cpu,
  Hammer,
  Hash,
  Layers,
  LayoutGrid,
  LayoutTemplate,
  Loader2,
  Music,
  Package,
  Search,
} from 'lucide-react'
import {
  globalSearch,
  normalizeSearchEntityKind,
  searchQueryKeys,
  type SearchEntityKind,
  type SearchHitDTO,
  type SearchScope,
} from '../../api/endpoints/search'
import { Badge } from '../../components/ui/Badge'
import { useI18n } from '../../i18n'
import { useMusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { formatReadableSnippet } from './searchMetaFormat'
import { useSearchCopyT } from './searchCopy'

export interface SpotlightQuickRoute {
  id: string
  route: string
  keywords: string
}

export const SPOTLIGHT_QUICK_ROUTES: readonly SpotlightQuickRoute[] = [
  { id: 'library', route: '/library', keywords: 'library vault all 素材库 全部' },
  { id: 'music', route: '/music', keywords: 'music audio soundtrack bgm 配乐 音频' },
  { id: 'tasks', route: '/tasks', keywords: 'tasks canvas board 任务 画布 看板' },
  { id: 'topics', route: '/topics', keywords: 'topics modules research 话题 模块 选题' },
  { id: 'build', route: '/build', keywords: 'build docs script storyboard 落地 文档 分镜' },
  { id: 'prototypes', route: '/prototypes', keywords: 'prototypes screen html ui mockup 原型 界面' },
  { id: 'monetize', route: '/monetize', keywords: 'monetize deliver packs export 作品交付 交付 导出' },
  { id: 'insights', route: '/insights', keywords: 'insights stats analytics 洞察 统计' },
  { id: 'tags', route: '/tags', keywords: 'tags 标签' },
  { id: 'search', route: '/search', keywords: 'search 全局搜索 搜索' },
  { id: 'ai', route: '/ai', keywords: 'ai mcp skills agents 技能' },
]

export function matchQuickRoutes(rawQuery: string): SpotlightQuickRoute[] {
  const clean = rawQuery.trim()
  if (!clean.startsWith('/')) return []
  const needle = clean.slice(1).trim().toLowerCase()
  if (!needle) return [...SPOTLIGHT_QUICK_ROUTES]
  return SPOTLIGHT_QUICK_ROUTES.filter(
    (item) =>
      item.route.toLowerCase().includes(needle) ||
      item.id.toLowerCase().includes(needle) ||
      item.keywords.toLowerCase().includes(needle),
  )
}

const AT_FILTER_PILLS: ReadonlyArray<{ scope: SearchScope; kind?: SearchEntityKind }> = [
  { scope: 'all' },
  { scope: 'assets', kind: 'asset' },
  { scope: 'projects', kind: 'project' },
  { scope: 'prototypes', kind: 'prototype' },
  { scope: 'topics', kind: 'topic' },
  { scope: 'tasks', kind: 'task' },
  { scope: 'tags', kind: 'tag' },
]

interface SpotlightPreviewPopoverProps {
  query: string
  onSelectHit: (hit: SearchHitDTO) => void
  onViewAll: () => void
  anchorRef?: RefObject<HTMLElement | null>
  popoverRef?: RefObject<HTMLDivElement | null>
}

const ENTITY_ICON_MAP = {
  task: <CheckSquare className="h-3.5 w-3.5 text-[var(--ok)]" />,
  topic: <LayoutGrid className="h-3.5 w-3.5 text-[var(--star)]" />,
  project: <Hammer className="h-3.5 w-3.5 text-[var(--signal)]" />,
  prototype: <LayoutTemplate className="h-3.5 w-3.5 text-[var(--signal)]" />,
  digest: <BookOpen className="h-3.5 w-3.5 text-[var(--ink-2)]" />,
  tag: <Hash className="h-3.5 w-3.5 text-[var(--ink-3)]" />,
  asset: <Layers className="h-3.5 w-3.5 text-[var(--ink-2)]" />,
} as const

const QUICK_ROUTE_ICON_MAP: Record<string, React.ReactNode> = {
  music: <Music className="h-3.5 w-3.5 text-[var(--signal)]" />,
  tasks: <CheckSquare className="h-3.5 w-3.5 text-[var(--ok)]" />,
  build: <Hammer className="h-3.5 w-3.5 text-[var(--signal)]" />,
  prototypes: <LayoutTemplate className="h-3.5 w-3.5 text-[var(--signal)]" />,
  monetize: <Package className="h-3.5 w-3.5 text-[var(--star)]" />,
  insights: <BarChart3 className="h-3.5 w-3.5 text-[var(--ink-2)]" />,
  tags: <Hash className="h-3.5 w-3.5 text-[var(--ink-3)]" />,
  search: <Search className="h-3.5 w-3.5 text-[var(--ink-2)]" />,
  ai: <Cpu className="h-3.5 w-3.5 text-[var(--ink-2)]" />,
}

export function SpotlightPreviewPopover({
  query,
  onSelectHit,
  onViewAll,
  anchorRef,
  popoverRef,
}: SpotlightPreviewPopoverProps) {
  const { locale, t } = useI18n()
  const mt = useMusicMobileT()
  const sc = useSearchCopyT()
  const clean = query.trim()
  const isSlashMode = clean.startsWith('/')
  const isAtMode = clean.startsWith('@')
  const effectiveQuery = isAtMode ? clean.slice(1).trim() : clean

  const [atScope, setAtScope] = useState<SearchScope>('all')
  const [coords, setCoords] = useState({ top: 56, left: 24, width: 560 })

  useLayoutEffect(() => {
    if (!clean || typeof window === 'undefined') return
    const updatePosition = () => {
      const vw = window.innerWidth || 1280
      const vh = window.innerHeight || 800
      const width = Math.min(560, Math.max(260, vw - 16))
      const rect = anchorRef?.current?.getBoundingClientRect()
      if (!rect) {
        setCoords({ top: 56, left: Math.max(8, (vw - width) / 2), width })
        return
      }
      const idealLeft = rect.left + rect.width / 2 - width / 2
      const left = Math.max(8, Math.min(idealLeft, vw - width - 8))
      const top = Math.max(8, Math.min(rect.bottom + 8, vh - 140))
      setCoords({ top, left, width })
    }
    updatePosition()
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, { capture: true, passive: true })
    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, { capture: true })
    }
  }, [anchorRef, clean])

  const searchParams = isAtMode
    ? { q: effectiveQuery, scope: atScope, limit: 12 }
    : { q: effectiveQuery, limit: 6 }

  const searchQuery = useQuery({
    queryKey: searchQueryKeys.query(searchParams),
    queryFn: ({ signal }) => globalSearch(searchParams, signal),
    enabled: Boolean(clean) && !isSlashMode && (isAtMode || effectiveQuery.length > 0),
    placeholderData: (prev) => prev,
    staleTime: 10_000,
    retry: false,
  })

  if (!clean) return null

  const quickRoutes = isSlashMode ? matchQuickRoutes(clean) : []
  const selectedKind = AT_FILTER_PILLS.find((p) => p.scope === atScope)?.kind
  const rawHits = searchQuery.data?.hits ?? []
  const filteredHits =
    isAtMode && selectedKind
      ? rawHits.filter((hit) => normalizeSearchEntityKind(hit.entity_kind) === selectedKind)
      : rawHits
  const hits = filteredHits.slice(0, isAtMode ? 6 : 5)
  const total = searchQuery.data?.total ?? hits.length

  const routeLabel = (id: string) => {
    const map: Record<string, string> = {
      music: mt('music'),
      library: t('nav.all'),
      tasks: t('nav.tasks'),
      topics: t('nav.topics'),
      build: t('nav.build'),
      prototypes: locale === 'zh-CN' ? '原型' : 'Prototypes',
      monetize: t('nav.monetize'),
      insights: t('nav.insights'),
      tags: t('nav.tags'),
      search: t('nav.search'),
      ai: t('nav.aiMcp'),
    }
    return map[id] ?? id
  }

  const atScopeLabel = (scope: SearchScope) => {
    if (scope === 'projects') return locale === 'zh-CN' ? '项目' : 'Projects'
    if (scope === 'prototypes') return locale === 'zh-CN' ? '原型' : 'Prototypes'
    const map: Record<SearchScope, string> = {
      all: t('search.scopeAll'),
      assets: t('search.scopeAssets'),
      projects: 'Projects',
      prototypes: 'Prototypes',
      topics: t('search.scopeTopics'),
      tasks: t('search.scopeTasks'),
      digests: t('search.scopeDigests'),
      tags: t('search.scopeTags'),
    }
    return map[scope]
  }

  const kindLabel = (kind: SearchEntityKind) => {
    const map: Record<SearchEntityKind, string> = {
      task: t('search.entityTask'),
      topic: t('search.entityTopic'),
      project: t('search.entityProject'),
      prototype: locale === 'zh-CN' ? '原型' : 'Prototype',
      digest: t('search.entityDigest'),
      tag: t('search.entityTag'),
      asset: t('search.entityAsset'),
    }
    return map[kind]
  }

  const popoverNode = (
    <div
      ref={popoverRef}
      data-testid="spotlight-preview-popover"
      data-popover-open="true"
      onMouseDown={(e) => e.preventDefault()}
      style={{ top: coords.top, left: coords.left, width: coords.width }}
      className="fixed z-[var(--z-popover)] max-h-[calc(100vh-16px)] overflow-y-auto rounded-[14px] border border-[var(--line-strong)] bg-[var(--bg-surface)] shadow-[var(--shadow-float)]"
    >
      {isAtMode && (
        <div
          data-testid="spotlight-at-filters"
          className="flex flex-wrap items-center gap-1 border-b border-[var(--line)] bg-[var(--bg-canvas)]/60 px-2.5 py-2"
        >
          <span className="mr-1 font-mono text-[10px] font-semibold text-[var(--signal)]">@</span>
          {AT_FILTER_PILLS.map((pill) => {
            const active = atScope === pill.scope
            return (
              <button
                key={pill.scope}
                type="button"
                data-testid={`spotlight-at-filter-${pill.scope}`}
                aria-pressed={active}
                onClick={() => setAtScope(pill.scope)}
                className={`rounded-full px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--signal)] text-[var(--signal-fg)]'
                    : 'border border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)]'
                }`}
              >
                {atScopeLabel(pill.scope)}
              </button>
            )
          })}
        </div>
      )}

      <div className="p-1.5">
        {isSlashMode ? (
          <div data-testid="spotlight-slash-routes" className="space-y-0.5">
            {quickRoutes.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-[var(--ink-3)]">
                {locale === 'zh-CN' ? '没有匹配的页面路由' : 'No matching workspace routes'}
              </div>
            ) : (
              quickRoutes.map((item) => {
                const label = routeLabel(item.id)
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`spotlight-route-${item.id}`}
                    onClick={() =>
                      onSelectHit({
                        entity_kind: 'project',
                        id: `route-${item.id}`,
                        title: label,
                        snippet: item.route,
                        route: item.route,
                      })
                    }
                    className="flex w-full items-center justify-between gap-2.5 rounded-[10px] px-2.5 py-2 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] border border-[var(--line)] bg-[var(--bg-canvas)]">
                        {QUICK_ROUTE_ICON_MAP[item.id] ?? <LayoutGrid className="h-3.5 w-3.5 text-[var(--ink-2)]" />}
                      </span>
                      <span className="truncate text-xs font-medium text-[var(--ink)]">{label}</span>
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[10px] text-[var(--ink-3)]">
                      <span>{item.route}</span>
                      <CornerDownLeft className="h-3 w-3" />
                    </span>
                  </button>
                )
              })
            )}
          </div>
        ) : searchQuery.isError ? (
          <div
            data-testid="spotlight-query-error"
            role="status"
            className="px-3 py-4 text-center text-xs text-[var(--danger)]"
          >
            <p>{sc('searchCopy.errorBody')}</p>
            <button
              type="button"
              className="mt-1 font-medium underline underline-offset-2 cursor-pointer"
              onClick={() => void searchQuery.refetch()}
            >
              {sc('searchCopy.retry')}
            </button>
          </div>
        ) : searchQuery.isFetching && hits.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-5 text-xs text-[var(--ink-3)]">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>{t('search.instantSearching')}</span>
          </div>
        ) : hits.length === 0 ? (
          <div className="px-3 py-4 text-center text-xs text-[var(--ink-3)]">
            {t('search.noInstantHits')}
          </div>
        ) : (
          <div className="space-y-0.5">
            {hits.map((hit) => {
              const kind = normalizeSearchEntityKind(hit.entity_kind)
              return (
                <button
                  key={`${kind}-${hit.id}`}
                  type="button"
                  data-testid={`spotlight-hit-${hit.id}`}
                  onClick={() => onSelectHit(hit)}
                  className="flex w-full items-start gap-2.5 rounded-[10px] px-2.5 py-2 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] border border-[var(--line)] bg-[var(--bg-canvas)]">
                    {ENTITY_ICON_MAP[kind]}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-medium text-[var(--ink)]">
                        {hit.title}
                      </span>
                      <Badge tone="neutral" className="shrink-0 text-[10px]">
                        {kindLabel(kind)}
                      </Badge>
                    </span>
                    {hit.snippet && (
                      <span className="mt-0.5 block truncate text-[11px] text-[var(--ink-3)]">
                        {formatReadableSnippet(hit.snippet)}
                      </span>
                    )}
                  </span>
                </button>
              )
            })}
          </div>
        )}
      </div>

      {!isSlashMode && (
        <div className="border-t border-[var(--line)] bg-[var(--bg-canvas)]/70 p-1.5">
          <button
            type="button"
            data-testid="spotlight-view-all-btn"
            onClick={onViewAll}
            className="flex w-full items-center justify-between rounded-[9px] px-2.5 py-1.5 text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              <Search className="h-3.5 w-3.5 text-[var(--ink-3)]" />
              <span>
                {t('search.viewAllInSearch')}
                {total > 0 ? ` (${total})` : ''}
              </span>
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[var(--ink-3)]">
              <span>↵</span>
              <ArrowRight className="h-3 w-3" />
            </span>
          </button>
        </div>
      )}
    </div>
  )

  return typeof document !== 'undefined' ? createPortal(popoverNode, document.body) : popoverNode
}
