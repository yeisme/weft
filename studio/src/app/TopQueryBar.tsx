import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import {
  HelpCircle,
  LayoutGrid,
  List,
  PanelLeft,
  PanelRight,
  Plus,
  Rows3,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react'
import { useI18n } from '../i18n'
import { useUIStore, type LibraryViewMode } from '../state/ui'
import {
  extractPredicateTokens,
  parseQueryTokens,
  removeQueryToken,
  SYNTAX_EXAMPLES,
} from '../features/vault/querySyntax'
import { buildLibraryUrl, parseLibraryUrlParams } from './router'

interface TopQueryBarProps {
  searchInputRef: React.RefObject<HTMLInputElement | null>
}

export function TopQueryBar({ searchInputRef }: TopQueryBarProps) {
  const { locale, t } = useI18n()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const urlParams = useMemo(() => parseLibraryUrlParams(searchParams), [searchParams])

  const sidebarCollapsed = useUIStore((s) => s.sidebarCollapsed)
  const toggleSidebar = useUIStore((s) => s.toggleSidebar)
  const inspectorOpen = useUIStore((s) => s.inspectorOpen)
  const toggleInspector = useUIStore((s) => s.toggleInspector)
  const openAiDock = useUIStore((s) => s.openAiDock)
  const filterStripOpen = useUIStore((s) => s.filterStripOpen)
  const toggleFilterStrip = useUIStore((s) => s.toggleFilterStrip)
  const viewMode = useUIStore((s) => s.viewMode)
  const setViewMode = useUIStore((s) => s.setViewMode)
  const openCaptureModal = useUIStore((s) => s.openCaptureModal)
  const lastQueryMs = useUIStore((s) => s.lastQueryMs)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)

  const urlQ = urlParams.q ?? ''
  const urlFreeText = useMemo(
    () =>
      parseQueryTokens(urlQ)
        .filter((tok) => !tok.isPredicate)
        .map((tok) => tok.raw)
        .join(' '),
    [urlQ],
  )
  const predicates = useMemo(() => extractPredicateTokens(urlQ), [urlQ])

  const [inputState, setInputState] = useState<{ base: string; value: string }>({
    base: urlQ,
    value: urlFreeText,
  })
  const inputValue = inputState.base === urlQ ? inputState.value : urlFreeText
  const setInputValue = (next: string) => setInputState({ base: urlQ, value: next })

  const [syntaxOpen, setSyntaxOpen] = useState(false)
  const syntaxRef = useRef<HTMLDivElement>(null)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const isLibrary = location.pathname === '/' || location.pathname === '/library'

  useEffect(
    () => () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
    },
    [],
  )

  useEffect(() => {
    if (!syntaxOpen) return
    const onDown = (e: MouseEvent) => {
      if (syntaxRef.current && !syntaxRef.current.contains(e.target as Node)) {
        setSyntaxOpen(false)
      }
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [syntaxOpen])

  const commitQuery = (nextFullQuery: string) => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current)
      debounceRef.current = null
    }
    const clean = nextFullQuery.trim()
    navigate(
      buildLibraryUrl({
        ...urlParams,
        q: clean || undefined,
      }),
      { replace: isLibrary },
    )
  }

  const combineWithPredicates = (freePart: string) =>
    [...predicates.map((p) => p.raw), freePart.trim()].filter(Boolean).join(' ')

  const routeTitle = useMemo(() => {
    if (location.pathname === '/tags') return t('nav.tags')
    if (location.pathname.startsWith('/build')) return t('nav.build')
    if (location.pathname === '/monetize') return t('nav.monetize')
    if (location.pathname === '/insights') return t('nav.insights')
    if (location.pathname === '/ai') return t('nav.aiMcp')
    if (urlParams.q === 'stage:spark') return t('nav.sparks')
    if (urlParams.sort === 'recent') return t('nav.recent')
    return t('nav.all')
  }, [location.pathname, t, urlParams.q, urlParams.sort])

  return (
    <header
      data-testid="top-query-bar"
      className="flex h-[44px] shrink-0 items-center gap-2.5 border-b border-[var(--line)] bg-[var(--bg-canvas)] px-3"
    >
      {/* Left: Sidebar toggle + active title */}
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          title={t('nav.toggleSidebar')}
          aria-label={t('nav.toggleSidebar')}
          onClick={toggleSidebar}
          className={`flex h-7 w-7 items-center justify-center rounded-[5px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer ${
            sidebarCollapsed ? 'bg-[var(--bg-hover)] text-[var(--ink)]' : ''
          }`}
        >
          <PanelLeft className="h-3.5 w-3.5" />
        </button>

        <span className="text-[13px] font-semibold tracking-tight text-[var(--ink)]">
          {routeTitle}
        </span>

        {isLibrary && lastQueryMs !== null && (
          <span className="hidden font-mono text-[10px] tabular-nums text-[var(--ink-3)] xl:inline">
            {lastQueryMs < 1 ? `${lastQueryMs.toFixed(2)}ms` : `${Math.round(lastQueryMs)}ms`}
          </span>
        )}
      </div>

      {/* Center: SOOTY Query-Syntax Input with inline removable token pills */}
      <div ref={syntaxRef} className="relative flex min-w-0 flex-1 items-center">
        <div className="flex h-7 w-full items-center gap-1 rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 transition-colors focus-within:border-[var(--line-strong)]">
          <Search className="h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]" />

          {predicates.length > 0 && (
            <div className="hidden max-w-[45%] items-center gap-1 overflow-x-auto sm:flex">
              {predicates.slice(0, 4).map((tok, idx) => (
                <span
                  key={`${tok.raw}-${idx}`}
                  data-testid={`query-token-${tok.field}`}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-[4px] border px-1.5 py-0.2 font-mono text-[10px] ${
                    tok.negated
                      ? 'border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger)]'
                      : 'border-[var(--signal-border)] bg-[var(--signal-bg)] text-[var(--signal)]'
                  }`}
                >
                  {tok.field === 'color' && (
                    <span
                      className="inline-block h-2 w-2 rounded-full border border-black/15"
                      style={{ backgroundColor: tok.value }}
                    />
                  )}
                  <span>{tok.raw}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${tok.raw}`}
                    onClick={() => {
                      const next = removeQueryToken(urlQ, tok.raw)
                      commitQuery(next)
                    }}
                    className="hover:opacity-70 cursor-pointer"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <input
            ref={searchInputRef}
            data-testid="sooty-query-input"
            value={inputValue}
            onChange={(e) => {
              const val = e.target.value
              setInputValue(val)
              if (debounceRef.current) {
                clearTimeout(debounceRef.current)
                debounceRef.current = null
              }
              if (!isLibrary) return
              if (val.endsWith(' ') || !val.includes(':')) {
                commitQuery(combineWithPredicates(val))
              } else {
                const trimmed = val.trim()
                if (trimmed && !trimmed.endsWith(':') && !/[><=]$/.test(trimmed)) {
                  debounceRef.current = setTimeout(() => {
                    debounceRef.current = null
                    commitQuery(combineWithPredicates(val))
                  }, 220)
                }
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                commitQuery(combineWithPredicates(inputValue))
              } else if (e.key === 'Backspace' && !inputValue && predicates.length > 0) {
                e.preventDefault()
                const last = predicates[predicates.length - 1]
                commitQuery(removeQueryToken(urlQ, last.raw))
              } else if (e.key === 'Escape') {
                if (inputValue || urlQ) {
                  setInputValue('')
                  commitQuery('')
                }
                e.currentTarget.blur()
              }
            }}
            placeholder={predicates.length > 0 ? '' : t('query.placeholder')}
            className="min-w-0 flex-1 bg-transparent text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
          />

          {(inputValue || urlQ) && (
            <button
              type="button"
              aria-label={t('query.clearAll')}
              onClick={() => {
                setInputValue('')
                commitQuery('')
              }}
              className="rounded-[4px] p-0.5 text-[var(--ink-3)] hover:text-[var(--ink)] cursor-pointer"
            >
              <X className="h-3 w-3" />
            </button>
          )}

          <button
            type="button"
            title={t('query.syntaxTitle')}
            aria-label={t('query.syntaxTitle')}
            onClick={() => setSyntaxOpen((v) => !v)}
            className="rounded-[4px] p-0.5 text-[var(--ink-3)] hover:text-[var(--ink)] cursor-pointer"
          >
            <HelpCircle className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Syntax Cheatsheet Popover */}
        {syntaxOpen && (
          <div
            data-testid="query-syntax-popover"
            className="weft-popover absolute left-0 top-full z-40 mt-1.5 w-full max-w-md rounded-[8px] border border-[var(--line-strong)] p-3 text-xs"
          >
            <div className="mb-1 font-semibold text-[var(--ink)]">{t('query.syntaxTitle')}</div>
            <p className="mb-2.5 text-[11px] text-[var(--ink-2)]">{t('query.syntaxHint')}</p>
            <div className="space-y-1">
              {SYNTAX_EXAMPLES.map((item) => (
                <button
                  key={item.expr}
                  type="button"
                  onClick={() => {
                    const next = urlQ ? `${urlQ.trim()} ${item.expr}` : item.expr
                    commitQuery(next)
                    setSyntaxOpen(false)
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-[5px] px-2 py-1 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <code className="font-mono text-[11px] text-[var(--signal)]">{item.expr}</code>
                  <span className="text-[11px] text-[var(--ink-2)]">
                    {locale === 'zh-CN' ? item.descZh : item.descEn}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Right: Filter toggle, View switcher, + Capture, AI dock & Inspector toggle */}
      <div className="flex shrink-0 items-center gap-1.5">
        {isLibrary && (
          <>
            <button
              type="button"
              data-testid="toggle-filter-strip"
              aria-pressed={filterStripOpen}
              onClick={toggleFilterStrip}
              className={`inline-flex h-7 items-center gap-1 rounded-[6px] border px-2 text-xs transition-colors cursor-pointer ${
                filterStripOpen
                  ? 'border-[var(--line-strong)] bg-[var(--bg-active)] text-[var(--ink)] font-medium'
                  : 'border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-2)] hover:text-[var(--ink)]'
              }`}
            >
              <SlidersHorizontal className="h-3 w-3" />
              <span className="hidden md:inline">{t('query.filter')}</span>
            </button>

            <div
              role="group"
              aria-label="Gallery view mode"
              className="flex h-7 items-center rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] p-0.5"
            >
              {(
                [
                  ['justified', Rows3, t('query.viewJustified')],
                  ['grid', LayoutGrid, t('query.viewGrid')],
                  ['list', List, t('query.viewList')],
                ] as const satisfies ReadonlyArray<readonly [LibraryViewMode, typeof Rows3, string]>
              ).map(([mode, Icon, label]) => (
                <button
                  key={mode}
                  type="button"
                  title={label}
                  aria-label={label}
                  aria-pressed={viewMode === mode}
                  onClick={() => setViewMode(mode)}
                  className={`flex h-5 w-6 items-center justify-center rounded-[4px] transition-colors cursor-pointer ${
                    viewMode === mode
                      ? 'bg-[var(--bg-active)] text-[var(--ink)]'
                      : 'text-[var(--ink-3)] hover:text-[var(--ink)]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                </button>
              ))}
            </div>
          </>
        )}

        {!daemonReadonly && (
          <button
            type="button"
            data-testid="top-capture-btn"
            onClick={() => openCaptureModal('local')}
            className="inline-flex h-7 items-center gap-1 rounded-[6px] bg-[var(--accent)] px-2.5 text-xs font-medium text-[var(--accent-fg)] hover:opacity-90 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('query.capture')}</span>
          </button>
        )}

        <button
          type="button"
          title={`${t('shortcuts.aiDock')} (⌘J)`}
          aria-label={t('shortcuts.aiDock')}
          onClick={openAiDock}
          className="flex h-7 w-7 items-center justify-center rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer"
        >
          <Sparkles className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          title={t('nav.toggleInspector')}
          aria-label={t('nav.toggleInspector')}
          aria-pressed={inspectorOpen}
          onClick={toggleInspector}
          className={`flex h-7 w-7 items-center justify-center rounded-[6px] border transition-colors cursor-pointer ${
            inspectorOpen
              ? 'border-[var(--line-strong)] bg-[var(--bg-active)] text-[var(--ink)]'
              : 'border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-2)] hover:text-[var(--ink)]'
          }`}
        >
          <PanelRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  )
}
