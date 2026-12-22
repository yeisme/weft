import {
  useEffect, useId, useLayoutEffect, useMemo, useRef, useState,
  type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import { Link, useInRouterContext } from 'react-router-dom'
import { Check, RefreshCw, Search } from 'lucide-react'
import type { AcpAgentDTO } from '../../api/endpoints/acp'
import type { AgentProviderDTO } from '../../api/types.gen'
import { useIsMobile } from '../../app/useIsMobile'
import { MobileBottomSheet } from '../../components/ui/MobileBottomSheet'
import { useI18n, type TranslatorFn } from '../../i18n'
import { useModelMenuT } from '../../i18n/modelMenuCopy'
import { formatAgentKind } from './agentLabels'
import { supportsModel, type AgentTarget } from './agentTarget'
import { buildMenuSections, type MenuRow } from './modelMenuSections'
import { useAgentCatalog, useProviderCatalogs, useProviders, usableProviders } from './useModelCatalog'

function placeMenu(anchor: DOMRect): CSSProperties {
  const margin = 8
  const gap = 6
  const vw = window.innerWidth
  const vh = window.innerHeight
  const width = Math.min(360, vw - margin * 2)
  const left = Math.max(margin, Math.min(anchor.left, vw - width - margin))
  const above = anchor.top - margin - gap
  const below = vh - anchor.bottom - margin - gap
  const up = above >= 280 || above >= below
  const maxHeight = Math.max(200, Math.min(460, up ? above : below))
  return up
    ? { left, width, maxHeight, bottom: vh - anchor.top + gap }
    : { left, width, maxHeight, top: anchor.bottom + gap }
}

interface ModelMenuProps {
  agents: readonly AcpAgentDTO[]
  current?: AcpAgentDTO
  target?: AgentTarget
  anchorRef: RefObject<HTMLElement | null>
  onSelect: (target: AgentTarget) => void
  onClose: () => void
}

/**
 * One popover for the whole "who answers" decision: agents as chips, then the browsed agent's
 * providers and models. Picking a row applies it immediately. Typing a model ID that is not listed
 * adds a "Use “…”" row, so there is no separate form and no blocking dialog.
 */
export function ModelMenu({ agents, current, target, anchorRef, onSelect, onClose }: ModelMenuProps) {
  const t = useModelMenuT()
  const { t: tr } = useI18n()
  const isMobile = useIsMobile()
  const inRouter = useInRouterContext()
  const listId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const [style, setStyle] = useState<CSSProperties>()
  const [query, setQuery] = useState('')
  const [browseId, setBrowseId] = useState(() =>
    agents.find((a) => a.id === target?.agent_id)?.id ?? current?.id ?? agents[0]?.id ?? '')
  const [hovered, setHovered] = useState<number | null>(null)

  const agent = agents.find((a) => a.id === browseId) ?? agents[0]
  const byok = agent?.kind === 'byok'
  const providersQuery = useProviders(byok)
  const providers = useMemo(() => usableProviders(providersQuery.data?.items), [providersQuery.data?.items])
  const catalogs = useProviderCatalogs(providers, byok)
  const agentCatalog = useAgentCatalog(byok ? undefined : agent, true)

  const kindLabel = useMemo(() => (kind: AgentProviderDTO['kind']) => providerKindLabel(kind, tr), [tr])
  const sections = useMemo(() => agent
    ? buildMenuSections({ agent, providers, catalogs, agentCatalog, target, query, t, kindLabel })
    : [], [agent, providers, catalogs, agentCatalog, target, query, t, kindLabel])
  const rows = useMemo(() => sections.flatMap((section) => section.rows), [sections])
  const sectionStarts = useMemo(() => {
    const starts: number[] = []
    let total = 0
    for (const section of sections) {
      starts.push(total)
      total += section.rows.length
    }
    return starts
  }, [sections])
  const selectedIndex = rows.findIndex((row) => row.selected)
  const active = rows.length ? Math.min(hovered ?? Math.max(0, selectedIndex), rows.length - 1) : -1
  const providerLoadError = byok && providersQuery.isError

  useLayoutEffect(() => {
    if (isMobile) return
    const anchor = anchorRef.current
    if (!anchor) return
    const place = () => setStyle(placeMenu(anchor.getBoundingClientRect()))
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && rootRef.current?.contains(event.target)) return
      place()
    }
    place()
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(place)
    observer?.observe(anchor)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [anchorRef, isMobile])

  // The popover mounts one layout pass after the first render (it needs the anchor rect). On phones the
  // sheet owns focus, and an auto-opened keyboard would cover the list.
  const placed = Boolean(style)
  useEffect(() => {
    if (!isMobile && placed) searchRef.current?.focus({ preventScroll: true })
  }, [isMobile, placed])

  useEffect(() => {
    // Escape closes only this menu: it must not also collapse the drawer or close a lightbox.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopImmediatePropagation()
      onClose()
    }
    // Pointer or focus leaving the menu dismisses it on desktop. On phones the bottom sheet owns
    // dismissal (backdrop tap, grabber swipe, Escape), so tapping its chrome must not close it early.
    const onOutside = (event: Event) => {
      const node = event.target
      if (!(node instanceof Node)) return
      if (rootRef.current?.contains(node) || anchorRef.current?.contains(node)) return
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    if (!isMobile) {
      document.addEventListener('pointerdown', onOutside, true)
      document.addEventListener('focusin', onOutside, true)
    }
    return () => {
      window.removeEventListener('keydown', onKey, true)
      document.removeEventListener('pointerdown', onOutside, true)
      document.removeEventListener('focusin', onOutside, true)
    }
  }, [anchorRef, isMobile, onClose])

  useEffect(() => {
    if (active >= 0) document.getElementById(`${listId}-${active}`)?.scrollIntoView?.({ block: 'nearest' })
  }, [active, listId])

  if (!agent) return null

  const choose = (row: MenuRow) => onSelect({ agent_id: agent.id, provider_id: row.providerId, model: row.model })
  const move = (delta: number) => {
    if (!rows.length) return
    setHovered((active + delta + rows.length) % rows.length)
  }
  const onSearchKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      move(event.key === 'ArrowDown' ? 1 : -1)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const row = rows[active]
      if (row) choose(row)
    }
  }

  const body = (
    <>
      <div className="relative shrink-0 border-b border-[var(--line)] px-2.5 py-2">
        <Search aria-hidden="true" className="pointer-events-none absolute left-5 top-1/2 size-3.5 -translate-y-1/2 text-[var(--ink-3)]" />
        <input
          ref={searchRef} type="search" value={query} data-testid="model-menu-search"
          role="combobox" aria-expanded="true" aria-controls={listId} aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          aria-label={t('searchPlaceholder')} placeholder={t('searchPlaceholder')} autoComplete="off" spellCheck={false}
          onChange={(event) => { setQuery(event.target.value); setHovered(null) }} onKeyDown={onSearchKeyDown}
          className="h-8 w-full rounded-[var(--radius-control-sm,8px)] bg-[var(--bg-well)] pl-8 pr-2 text-xs text-[var(--ink)] outline-none placeholder:text-[var(--ink-3)] focus-visible:ring-2 focus-visible:ring-[var(--focus-halo)]"
        />
      </div>

      {agents.length > 1 && (
        <div role="tablist" aria-label={t('agentTabs')} className="flex shrink-0 gap-1 overflow-x-auto border-b border-[var(--line)] px-2.5 py-1.5">
          {agents.map((item) => (
            <button
              key={item.id} type="button" role="tab" aria-selected={item.id === agent.id}
              data-testid={`model-menu-agent-${item.id}`} title={formatAgentKind(item.kind, tr)}
              onClick={() => { setBrowseId(item.id); setQuery(''); setHovered(null) }}
              className={`inline-flex h-6 max-w-[160px] shrink-0 cursor-pointer items-center whitespace-nowrap rounded-full px-2.5 text-[11px] font-medium ${
                item.id === agent.id ? 'bg-[var(--ink)] text-[var(--bg-surface)]' : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
              }`}
            >
              <span className="truncate">{item.name}</span>
              {item.id === target?.agent_id && item.id !== agent.id && <span aria-hidden="true" className="ml-1.5 size-1.5 shrink-0 rounded-full bg-[var(--signal)]" />}
            </button>
          ))}
        </div>
      )}

      <div id={listId} role="listbox" aria-label={t('menuTitle')} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5">
        {providerLoadError && (
          <div role="status" className="flex items-center gap-2 px-2 py-1.5 text-[11px] text-[var(--danger)]">
            <span className="min-w-0 flex-1">{tr('ai.providerLoadError')}</span>
            <button type="button" className="cursor-pointer font-medium underline underline-offset-2" onClick={() => void providersQuery.refetch()}>{t('retry')}</button>
          </div>
        )}
        {sections.map((section, sectionIndex) => {
          const start = sectionStarts[sectionIndex] ?? 0
          return (
            <div key={section.key} role="group" aria-label={section.title ?? agent.name} data-testid={`model-section-${section.key}`} className="pb-1">
              {section.title && (
                <div className="flex min-w-0 items-center gap-1.5 px-2 pb-0.5 pt-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-[var(--ink-3)]">
                  <span className="min-w-0 truncate">{section.title}</span>
                  {section.kind && <span className="shrink-0 font-normal normal-case">{section.kind}</span>}
                  {section.tags.map((tag) => (
                    <span key={tag} className="shrink-0 rounded-full bg-[var(--bg-well)] px-1.5 py-px text-[10px] font-medium normal-case text-[var(--ink-2)]">{tag}</span>
                  ))}
                </div>
              )}
              {section.rows.map((row, i) => {
                const index = start + i
                return (
                  <button
                    key={row.key} id={`${listId}-${index}`} type="button" role="option" aria-selected={row.selected}
                    data-active={index === active ? 'true' : undefined} data-testid="model-option"
                    onMouseMove={() => hovered !== index && setHovered(index)} onClick={() => choose(row)}
                    className="flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-[var(--radius-control-sm,8px)] px-2 py-1 text-left text-xs text-[var(--ink)] data-[active=true]:bg-[var(--bg-hover)]"
                  >
                    <Check aria-hidden="true" className={`size-3.5 shrink-0 text-[var(--signal)] ${row.selected ? '' : 'invisible'}`} />
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate ${row.mono ? 'font-mono text-[11.5px]' : ''} ${row.selected ? 'font-semibold' : ''}`}>{row.label}</span>
                      {row.description && <span className="block truncate text-[10.5px] text-[var(--ink-3)]">{row.description}</span>}
                    </span>
                    {row.tag && <span className="shrink-0 rounded-full bg-[var(--bg-well)] px-1.5 py-px text-[10px] font-medium text-[var(--ink-2)]">{row.tag}</span>}
                  </button>
                )
              })}
              {section.loading && (
                <div aria-busy="true" role="status" className="space-y-1.5 px-2 py-1.5">
                  <span className="sr-only">{t('loading')}</span>
                  {[72, 54, 64].map((w) => <div key={w} aria-hidden="true" className="h-3 animate-pulse rounded bg-[var(--bg-well)]" style={{ width: `${w}%` }} />)}
                </div>
              )}
              {section.note && (
                <div role="status" title={section.noteTitle} className="flex items-start gap-2 px-2 py-1 text-[10.5px] text-[var(--ink-3)]">
                  <span className="min-w-0 flex-1">{section.note}</span>
                  {section.retry && (
                    <button type="button" aria-label={t('retry')} title={t('retry')} onClick={section.retry}
                      className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded text-[var(--ink-2)] hover:bg-[var(--bg-hover)]">
                      <RefreshCw className="size-3" />
                    </button>
                  )}
                </div>
              )}
            </div>
          )
        })}
        {!rows.length && !sections.some((s) => s.loading) && (
          <div role="status" className="px-2 py-4 text-center text-[11px] text-[var(--ink-3)]">{t('noMatches')}</div>
        )}
      </div>

      <div className="shrink-0 space-y-1 border-t border-[var(--line)] px-3 py-2 text-[10.5px] text-[var(--ink-3)]">
        {!query.trim() && supportsModel(agent.kind, agent.command) && <p>{t('customHint')}</p>}
        <p>{t('scopeNote')}</p>
        {inRouter && (
          <div className="flex gap-3 pt-0.5 text-[11px] font-medium text-[var(--signal)]">
            <Link to="/ai?tab=agents" onClick={onClose}>{t('manageAgents')}</Link>
            <Link to="/ai?tab=providers" onClick={onClose}>{t('manageProviders')}</Link>
          </div>
        )}
      </div>
    </>
  )

  if (isMobile) {
    return (
      <MobileBottomSheet open onClose={onClose} title={t('menuTitle')} closeLabel={tr('common.close')} testId="model-menu-sheet">
        <div ref={rootRef} role="dialog" aria-label={t('switchLabel')} data-testid="model-menu" data-popover-open="true" className="flex max-h-[70dvh] min-h-0 flex-col">
          {body}
        </div>
      </MobileBottomSheet>
    )
  }
  if (!style) return null
  return createPortal(
    <div
      ref={rootRef} role="dialog" aria-label={t('switchLabel')} data-testid="model-menu" data-popover-open="true" style={style}
      className="at-float weft-popover-enter fixed z-[var(--z-popover)] flex flex-col overflow-hidden rounded-[14px] border border-[var(--line-strong)] bg-[var(--bg-surface)] text-xs shadow-[var(--shadow-float)]"
    >
      {body}
    </div>,
    document.body,
  )
}

function providerKindLabel(kind: AgentProviderDTO['kind'], t: TranslatorFn): string {
  switch (kind) {
    case 'openai': return t('ai.providerKindOpenai')
    case 'anthropic': return t('ai.providerKindAnthropic')
    case 'gemini': return t('ai.providerKindGemini')
    default: return t('ai.providerKindCompat')
  }
}
