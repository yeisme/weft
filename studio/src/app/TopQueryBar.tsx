import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { HelpCircle, Plus, Search, Sparkles, X } from 'lucide-react'
import type { SearchHitDTO } from '../api/endpoints/search'
import { UndoHistoryPopover } from '../components/ui/UndoHistoryPopover'
import { SpotlightPreviewPopover } from '../features/search/SpotlightPreviewPopover'
import {
  extractPredicateTokens,
  parseQueryTokens,
  removeQueryToken,
} from '../features/vault/querySyntax'
import { useI18n } from '../i18n'
import { useMusicMobileT } from '../i18n/m17MusicMobileCopy'
import { useUIStore } from '../state/ui'
import { MobileMenuButton } from './MobileShellChrome'
import { QuerySyntaxPopover } from './QuerySyntaxPopover'
import { buildLibraryUrl, parseLibraryUrlParams } from './router'
import { ThemeSwitcher } from './ThemeSwitcher'
import { TopLibraryControls } from './TopLibraryControls'
import { useIsMobile } from './useIsMobile'

interface TopQueryBarProps {
  searchInputRef: React.RefObject<HTMLInputElement | null>
}

export function TopQueryBar({ searchInputRef }: TopQueryBarProps) {
  const { t } = useI18n()
  const mt = useMusicMobileT()
  const isMobile = useIsMobile()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const urlParams = useMemo(() => parseLibraryUrlParams(searchParams), [searchParams])

  const setInspectorTab = useUIStore((s) => s.setInspectorTab)
  const setRightDrawerMode = useUIStore((s) => s.setRightDrawerMode)
  const openCaptureModal = useUIStore((s) => s.openCaptureModal)
  const lastQueryMs = useUIStore((s) => s.lastQueryMs)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)

  const isLibrary = location.pathname === '/' || location.pathname === '/library'
  const isSearchPage = location.pathname === '/search'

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
  const [spotlightOpen, setSpotlightOpen] = useState(false)
  const [spotlightQuery, setSpotlightQuery] = useState('')
  const searchWrapRef = useRef<HTMLDivElement>(null)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const spotlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
      if (spotlightTimerRef.current) clearTimeout(spotlightTimerRef.current)
    },
    [],
  )

  useEffect(() => {
    if (!syntaxOpen && !spotlightOpen) return
    const onDown = (e: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setSyntaxOpen(false)
        setSpotlightOpen(false)
      }
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [spotlightOpen, syntaxOpen])

  const commitQuery = (nextFullQuery: string) => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current)
      debounceRef.current = null
    }
    const clean = nextFullQuery.trim()
    navigate(buildLibraryUrl({ ...urlParams, q: clean || undefined }), { replace: isLibrary })
  }

  const combineWithPredicates = (freePart: string) =>
    [...predicates.map((p) => p.raw), freePart.trim()].filter(Boolean).join(' ')

  const openFullSearch = (rawQuery: string) => {
    const clean = rawQuery.trim()
    setSpotlightOpen(false)
    setSyntaxOpen(false)
    navigate(clean ? `/search?q=${encodeURIComponent(clean)}` : '/search')
  }

  const handleSelectSpotlightHit = (hit: SearchHitDTO) => {
    setSpotlightOpen(false)
    navigate(hit.route || '/search')
  }

  const routeTitle = useMemo(() => {
    if (location.pathname === '/search') return t('nav.search')
    if (location.pathname === '/tags') return t('nav.tags')
    if (location.pathname === '/tasks') return t('nav.tasks')
    if (location.pathname === '/topics') return t('nav.topics')
    if (location.pathname.startsWith('/build')) return t('nav.build')
    if (location.pathname === '/monetize') return t('nav.monetize')
    if (location.pathname === '/insights') return t('nav.insights')
    if (location.pathname === '/sync') return t('sync.title')
    if (location.pathname === '/ai') return t('nav.aiMcp')
    if (urlParams.q === 'stage:spark') return t('nav.sparks')
    if (urlParams.sort === 'recent') return t('nav.recent')
    return t('nav.all')
  }, [location.pathname, t, urlParams.q, urlParams.sort])

  const title = location.pathname === '/music' ? mt('music') : routeTitle

  const showSpotlight =
    spotlightOpen && !syntaxOpen && !isSearchPage && Boolean(spotlightQuery.trim())

  return (
    <header
      data-testid="top-query-bar"
      className={`relative z-20 flex shrink-0 items-center border-b border-[var(--line)] bg-[var(--bg-glass)] backdrop-blur-md ${
        isMobile ? 'h-[56px] gap-1.5 px-2' : 'h-[48px] gap-2 px-3'
      }`}
    >
      {isMobile && <MobileMenuButton />}
      <div className={`${isMobile ? 'hidden' : 'flex'} shrink-0 items-center gap-1.5`}>
        <span className="whitespace-nowrap text-[13px] font-semibold tracking-tight text-[var(--ink)]">
          {title}
        </span>

        {isLibrary && lastQueryMs !== null && (
          <span className="hidden font-mono text-[10px] tabular-nums text-[var(--ink-3)] 2xl:inline">
            {lastQueryMs < 1 ? `${lastQueryMs.toFixed(2)}ms` : `${Math.round(lastQueryMs)}ms`}
          </span>
        )}
      </div>

      {/* Center: macOS Spotlight Glass Capsule with Instant Preview & SOOTY Chips */}
      <div
        ref={searchWrapRef}
        className={`relative flex flex-1 items-center justify-center ${isMobile ? 'min-w-0' : 'min-w-[200px]'}`}
      >
        <div
          className={`flex w-full max-w-[540px] items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--bg-surface)]/90 shadow-2xs backdrop-blur-md transition-all focus-within:border-[var(--line-strong)] focus-within:bg-[var(--bg-surface)] focus-within:shadow-xs ${
            isMobile ? 'h-11 px-3' : 'h-8 px-2.5'
          }`}
        >
          <Search className="h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]" />

          {predicates.length > 0 && (
            <div className="hidden max-w-[45%] items-center gap-1 overflow-x-auto sm:flex">
              {predicates.slice(0, 4).map((tok, idx) => (
                <span
                  key={`${tok.raw}-${idx}`}
                  data-testid={`query-token-${tok.field}`}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] ${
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
                    onClick={() => commitQuery(removeQueryToken(urlQ, tok.raw))}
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
            onFocus={() => {
              if (!isSearchPage && inputValue.trim()) {
                setSpotlightQuery(inputValue.trim())
                setSpotlightOpen(true)
              }
            }}
            onChange={(e) => {
              const val = e.target.value
              setInputValue(val)
              if (debounceRef.current) {
                clearTimeout(debounceRef.current)
                debounceRef.current = null
              }
              if (spotlightTimerRef.current) {
                clearTimeout(spotlightTimerRef.current)
                spotlightTimerRef.current = null
              }

              const trimmed = val.trim()
              if (!isSearchPage && trimmed && !trimmed.includes(':')) {
                setSpotlightOpen(true)
                spotlightTimerRef.current = setTimeout(() => {
                  spotlightTimerRef.current = null
                  setSpotlightQuery(trimmed)
                }, 140)
              } else {
                setSpotlightOpen(false)
                setSpotlightQuery('')
              }

              if (!isLibrary) return
              if (val.endsWith(' ') || !val.includes(':')) {
                commitQuery(combineWithPredicates(val))
              } else if (trimmed && !trimmed.endsWith(':') && !/[><=]$/.test(trimmed)) {
                debounceRef.current = setTimeout(() => {
                  debounceRef.current = null
                  commitQuery(combineWithPredicates(val))
                }, 220)
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                const full = combineWithPredicates(inputValue)
                if (!isLibrary || (!full.includes(':') && spotlightOpen)) {
                  openFullSearch(full)
                } else {
                  setSpotlightOpen(false)
                  commitQuery(full)
                }
              } else if (e.key === 'Backspace' && !inputValue && predicates.length > 0) {
                e.preventDefault()
                const last = predicates[predicates.length - 1]
                commitQuery(removeQueryToken(urlQ, last.raw))
              } else if (e.key === 'Escape') {
                setSpotlightOpen(false)
                setSyntaxOpen(false)
                if (inputValue || urlQ) {
                  setInputValue('')
                  if (isLibrary) commitQuery('')
                }
                e.currentTarget.blur()
              }
            }}
            placeholder={
              predicates.length > 0
                ? ''
                : isMobile
                  ? t('nav.search')
                  : t('search.spotlightPlaceholder')
            }
            className={`flex-1 bg-transparent text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none ${
              isMobile ? 'min-w-0' : 'min-w-[130px]'
            }`}
          />

          {inputValue || urlQ ? (
            <button
              type="button"
              aria-label={t('query.clearAll')}
              onClick={() => {
                setInputValue('')
                setSpotlightQuery('')
                setSpotlightOpen(false)
                if (isLibrary) commitQuery('')
              }}
              className="rounded-full p-0.5 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
            >
              <X className="h-3 w-3" />
            </button>
          ) : (
            <kbd className="hidden rounded-[5px] border border-[var(--line)] bg-[var(--bg-well)] px-1.5 py-0.5 font-mono text-[10px] leading-none text-[var(--ink-3)] 2xl:inline-block">
              ⌘K
            </kbd>
          )}

          {!isMobile && (
            <button
              type="button"
              title={t('query.syntaxTitle')}
              aria-label={t('query.syntaxTitle')}
              onClick={() => {
                setSpotlightOpen(false)
                setSyntaxOpen((v) => !v)
              }}
              className="rounded-full p-0.5 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
            >
              <HelpCircle className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {showSpotlight && (
          <SpotlightPreviewPopover
            query={spotlightQuery}
            onSelectHit={handleSelectSpotlightHit}
            onViewAll={() => openFullSearch(combineWithPredicates(inputValue))}
          />
        )}

        {syntaxOpen && (
          <QuerySyntaxPopover
            onInsertExpr={(expr, keepInputFocus) => {
              if (keepInputFocus) {
                setInputValue(inputValue ? `${inputValue.trim()} ${expr}` : expr)
                setSyntaxOpen(false)
                searchInputRef.current?.focus()
                return
              }
              const next = urlQ ? `${urlQ.trim()} ${expr}` : expr
              commitQuery(next)
              setSyntaxOpen(false)
            }}
          />
        )}
      </div>

      {/* Right: Library Controls (exact interface), Undo/Redo, Theme Swatch, Capture, AI */}
      <div className="flex shrink-0 items-center gap-1">
        {isLibrary && !isMobile && <TopLibraryControls />}

        <UndoHistoryPopover />

        {!isMobile && <ThemeSwitcher />}

        {!daemonReadonly && (
          <button
            type="button"
            data-testid="top-capture-btn"
            aria-label={t('query.capture')}
            onClick={() => openCaptureModal('local')}
            className={`inline-flex items-center justify-center gap-1 rounded-full bg-[var(--accent)] text-xs font-medium text-[var(--accent-fg)] shadow-xs transition-all hover:opacity-90 active:scale-[0.98] cursor-pointer ${
              isMobile ? 'h-11 w-11 px-0' : 'h-7 px-2.5'
            }`}
          >
            <Plus className={isMobile ? 'h-4 w-4' : 'h-3.5 w-3.5'} />
            {!isMobile && <span>{t('query.capture')}</span>}
          </button>
        )}

        <button
          type="button"
          title={t('inspector.ai')}
          aria-label={t('inspector.ai')}
          onClick={() => { setInspectorTab('ai'); setRightDrawerMode('pinned') }}
          className={`flex items-center justify-center border border-[var(--line)] bg-[var(--bg-surface)]/80 text-[var(--ink-2)] transition-colors hover:border-[var(--line-strong)] hover:text-[var(--ink)] cursor-pointer ${
            isMobile ? 'h-11 w-11 rounded-full' : 'h-7 w-7 rounded-[9px]'
          }`}
        >
          <Sparkles className={isMobile ? 'h-4 w-4' : 'h-3.5 w-3.5'} />
        </button>

      </div>
    </header>
  )
}
