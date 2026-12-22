import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { HelpCircle, Search, X } from 'lucide-react'
import type { SearchHitDTO } from '../api/endpoints/search'
import { Tooltip } from '../components/ui/Tooltip'
import { matchQuickRoutes, SpotlightPreviewPopover } from '../features/search/SpotlightPreviewPopover'
import {
  extractPredicateTokens,
  parseQueryTokens,
  type QueryToken,
} from '../features/vault/querySyntax'
import { useI18n } from '../i18n'
import { QuerySyntaxPopover } from './QuerySyntaxPopover'
import { buildLibraryUrl, parseLibraryUrlParams } from './router'

export interface TopSearchCapsuleProps {
  searchInputRef: React.RefObject<HTMLInputElement | null>
  isMobile: boolean
  compact?: boolean
}

const SINGLE_VALUE_FIELDS = new Set(['stage', 'type', 'source', 'color', 'rating'])

function mergePredicatesWithInput(existingPredicates: readonly QueryToken[], rawInput: string): string {
  const inputTokens = parseQueryTokens(rawInput)
  const newPredicates = inputTokens.filter((tok) => tok.isPredicate)
  const freeTokens = inputTokens.filter((tok) => !tok.isPredicate)
  const merged = [...existingPredicates]

  for (const nextTok of newPredicates) {
    if (!nextTok.negated && SINGLE_VALUE_FIELDS.has(nextTok.field)) {
      for (let i = merged.length - 1; i >= 0; i -= 1) {
        if (!merged[i].negated && merged[i].field === nextTok.field) {
          merged.splice(i, 1)
        }
      }
    }
    if (!merged.some((tok) => tok.raw.toLowerCase() === nextTok.raw.toLowerCase())) {
      merged.push(nextTok)
    }
  }

  return [...merged.map((tok) => tok.raw), ...freeTokens.map((tok) => tok.raw)].join(' ').trim()
}

export function TopSearchCapsule({ searchInputRef, isMobile, compact = false }: TopSearchCapsuleProps) {
  const { t } = useI18n()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const urlParams = useMemo(() => parseLibraryUrlParams(searchParams), [searchParams])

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
  const [focused, setFocused] = useState(false)
  const searchWrapRef = useRef<HTMLDivElement>(null)
  const pillWrapRef = useRef<HTMLDivElement>(null)
  const spotlightPopoverRef = useRef<HTMLDivElement>(null)
  const syntaxPopoverRef = useRef<HTMLDivElement>(null)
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
      const target = e.target as Node
      if (
        searchWrapRef.current?.contains(target) ||
        spotlightPopoverRef.current?.contains(target) ||
        syntaxPopoverRef.current?.contains(target)
      ) {
        return
      }
      setSyntaxOpen(false)
      setSpotlightOpen(false)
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
    mergePredicatesWithInput(predicates, freePart)

  const clearKeywordsOnly = () => {
    setInputValue('')
    setSpotlightQuery('')
    setSpotlightOpen(false)
    if (isLibrary) {
      commitQuery(predicates.map((p) => p.raw).join(' '))
    }
  }

  const openFullSearch = (rawQuery: string) => {
    const clean = rawQuery.trim()
    setSpotlightOpen(false)
    setSyntaxOpen(false)
    navigate(clean ? `/search?q=${encodeURIComponent(clean)}` : '/search')
  }

  const handleSelectSpotlightHit = (hit: SearchHitDTO) => {
    if (inputValue.trim().startsWith('/') || inputValue.trim().startsWith('@')) {
      setInputValue('')
      setSpotlightQuery('')
    }
    setSpotlightOpen(false)
    navigate(hit.route || '/search')
  }

  const showSpotlight =
    spotlightOpen && !syntaxOpen && !isSearchPage && Boolean(spotlightQuery.trim())
  const compactCollapsed = compact && !isMobile && !focused && !inputValue && !syntaxOpen && !spotlightOpen

  return (
    <div
      ref={searchWrapRef}
      className={`relative flex items-center justify-center ${
        isMobile
          ? 'min-w-0 flex-1'
          : compactCollapsed
            ? 'w-8 shrink-0'
            : compact
              ? 'w-[216px] shrink-0'
              : 'min-w-[108px] flex-1'
      }`}
    >
      <div
        ref={pillWrapRef}
        onClick={() => {
          if (compactCollapsed) searchInputRef.current?.focus()
        }}
        className={`at-well flex w-full max-w-[480px] items-center rounded-full border border-[var(--line)] bg-[var(--bg-surface)] shadow-2xs focus-within:border-[var(--line-strong)] focus-within:shadow-xs ${
          isMobile
            ? 'h-11 gap-1.5 px-3'
            : compactCollapsed
              ? 'h-8 cursor-pointer justify-center gap-0 px-0 hover:bg-[var(--bg-hover)]'
              : 'h-8 gap-1.5 px-2.5'
        }`}
      >
        <Search className="h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]" />

        <input
          ref={searchInputRef}
          data-testid="sooty-query-input"
          aria-label={t('nav.search')}
          value={inputValue}
          onFocus={() => {
            setFocused(true)
            if (!isSearchPage && inputValue.trim()) {
              setSpotlightQuery(inputValue.trim())
              setSpotlightOpen(true)
            }
          }}
          onBlur={() => setFocused(false)}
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
            const isCommandPrefix = trimmed.startsWith('@') || trimmed.startsWith('/')
            if (!isSearchPage && trimmed && (!trimmed.includes(':') || isCommandPrefix)) {
              setSpotlightOpen(true)
              if (isCommandPrefix) {
                setSpotlightQuery(trimmed)
              } else {
                spotlightTimerRef.current = setTimeout(() => {
                  spotlightTimerRef.current = null
                  setSpotlightQuery(trimmed)
                }, 140)
              }
            } else {
              setSpotlightOpen(false)
              setSpotlightQuery('')
            }

            if (!isLibrary || isCommandPrefix) return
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
              const trimmed = inputValue.trim()
              if (trimmed.startsWith('/')) {
                const matchedRoute = matchQuickRoutes(trimmed)[0]?.route
                if (matchedRoute) {
                  setInputValue('')
                  setSpotlightQuery('')
                  setSpotlightOpen(false)
                  navigate(matchedRoute)
                }
                return
              }
              if (trimmed.startsWith('@')) {
                setInputValue('')
                setSpotlightQuery('')
                openFullSearch(trimmed.slice(1).trim())
                return
              }
              const inputHasPredicate = parseQueryTokens(inputValue).some((tok) => tok.isPredicate)
              const full = combineWithPredicates(inputValue)
              if (!isLibrary || (!inputHasPredicate && !full.includes(':') && spotlightOpen)) {
                openFullSearch(full)
              } else {
                setSpotlightOpen(false)
                commitQuery(full)
              }
            } else if (e.key === 'Escape') {
              setSpotlightOpen(false)
              setSyntaxOpen(false)
              if (inputValue) {
                clearKeywordsOnly()
              }
              e.currentTarget.blur()
            }
          }}
          placeholder={
            isMobile
              ? t('nav.search')
              : t('search.spotlightPlaceholder')
          }
          className={`weft-bare-input bg-transparent text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none ${
            compactCollapsed
              ? 'w-0 min-w-0 opacity-0'
              : 'min-w-0 flex-1'
          }`}
        />

        {!compactCollapsed && inputValue ? (
          <button
            type="button"
            data-testid="search-clear-keywords"
            aria-label={t('query.clearAll')}
            onClick={clearKeywordsOnly}
            className="rounded-full p-0.5 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            <X className="h-3 w-3" />
          </button>
        ) : !compactCollapsed ? (
          <kbd className="weft-kbd hidden 2xl:inline-block">⌘K</kbd>
        ) : null}

        {!isMobile && !compactCollapsed && (
          <Tooltip label={t('query.syntaxTitle')} side="bottom">
            <button
              type="button"
              aria-label={t('query.syntaxTitle')}
              onClick={() => {
                setSpotlightOpen(false)
                setSyntaxOpen((v) => !v)
              }}
              className="rounded-full p-0.5 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
            >
              <HelpCircle className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
        )}
      </div>

      {showSpotlight && (
        <SpotlightPreviewPopover
          query={spotlightQuery}
          anchorRef={pillWrapRef}
          popoverRef={spotlightPopoverRef}
          onSelectHit={handleSelectSpotlightHit}
          onViewAll={() => {
            const raw = inputValue.trim()
            const q = raw.startsWith('@') ? raw.slice(1).trim() : combineWithPredicates(inputValue)
            openFullSearch(q)
          }}
        />
      )}

      {syntaxOpen && (
        <QuerySyntaxPopover
          anchorRef={pillWrapRef}
          popoverRef={syntaxPopoverRef}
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
  )
}
