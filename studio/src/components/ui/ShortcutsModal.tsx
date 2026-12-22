import { useMemo, useState, type ReactNode } from 'react'
import { useInRouterContext, useLocation } from 'react-router-dom'
import { Keyboard, Search } from 'lucide-react'
import { useI18n } from '../../i18n'
import { useAgentT } from '../../i18n/m18AgentCopy'
import { useM20ShellAiT } from '../../i18n/m20ShellAiCopy'
import { useUIStore } from '../../state/ui'
import { EmptyState } from './EmptyState'
import { Modal } from './Modal'
import { SHORTCUT_CATALOG, SHORTCUT_SECTIONS, type ShortcutSectionId } from './shortcutCatalog'

function routeSectionForPathname(pathname: string): ShortcutSectionId {
  if (pathname.startsWith('/music')) return 'music'
  if (pathname.startsWith('/build')) return 'build'
  if (pathname === '/' || pathname.startsWith('/library')) return 'library'
  return 'global'
}

function RouterPathnameReader({ children }: { children: (pathname: string) => ReactNode }) {
  const { pathname } = useLocation()
  return <>{children(pathname)}</>
}

function ShortcutsModalBody({ pathname }: { pathname: string }) {
  const { locale, t } = useI18n()
  const agentT = useAgentT()
  const tM20 = useM20ShellAiT()
  const open = useUIStore((s) => s.shortcutsOpen)
  const setOpen = useUIStore((s) => s.setShortcutsOpen)
  const [query, setQuery] = useState('')

  const normalized = query.trim().toLowerCase()
  const activeSection = routeSectionForPathname(pathname)

  const filteredSections = useMemo(() => {
    const mapped = SHORTCUT_SECTIONS.map((sec) => {
      const items = SHORTCUT_CATALOG.filter((item) => {
        if (item.section !== sec.id) return false
        if (!normalized) return true
        const label = item.label[locale === 'zh-CN' ? 'zh-CN' : 'en'].toLowerCase()
        const keys = item.keys.join(' ').toLowerCase()
        return label.includes(normalized) || keys.includes(normalized)
      })
      return { ...sec, items }
    }).filter((sec) => sec.items.length > 0)

    return mapped.sort((a, b) => {
      if (a.id === activeSection && b.id !== activeSection) return -1
      if (b.id === activeSection && a.id !== activeSection) return 1
      return 0
    })
  }, [activeSection, locale, normalized])

  return (
    <Modal
      open={open}
      onClose={() => {
        setQuery('')
        setOpen(false)
      }}
      title={t('shortcuts.title')}
      widthClass="max-w-2xl"
    >
      <div className="space-y-4">
        <div
          data-testid="shortcuts-search-wrapper"
          className="weft-field relative flex h-11 items-center rounded-[var(--radius-control)] focus-within:border-[var(--line-strong)] focus-within:ring-2 focus-within:ring-[var(--focus-ring)] md:h-8"
        >
          <Search className="pointer-events-none ml-2.5 h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tM20('shortcutsFilterPlaceholder')}
            aria-label={tM20('shortcutsFilterPlaceholder')}
            data-testid="shortcuts-search-input"
            className="weft-bare-input h-full w-full bg-transparent pl-2 pr-3 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] outline-none"
          />
        </div>

        {filteredSections.length === 0 ? (
          <EmptyState
            variant="inline"
            icon={<Keyboard className="h-4 w-4" />}
            title={agentT('shortcutsEmpty')}
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {filteredSections.map((sec) => {
              const isRouteMatch = sec.id === activeSection
              return (
                <section
                  key={sec.id}
                  data-testid={`shortcuts-section-${sec.id}`}
                  data-route-match={isRouteMatch ? 'true' : 'false'}
                  className={`at-card at-bound space-y-1.5 p-3 ${
                    isRouteMatch ? 'bg-[var(--card-selected-bg)] outline outline-1 -outline-offset-1 outline-[var(--card-selected-line)]' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="at-kicker">
                      {agentT(sec.titleKey)}
                    </h3>
                    {isRouteMatch && (
                      <span
                        data-testid="shortcuts-active-route-badge"
                        className="rounded-full bg-[var(--signal)]/15 px-2 py-0.5 text-[10px] font-medium text-[var(--signal)]"
                      >
                        {tM20('shortcutsActiveRouteBadge')}
                      </span>
                    )}
                  </div>
                  <div className="divide-y divide-[var(--line)]">
                    {sec.items.map((item) => (
                      <div key={item.id} className="flex items-center justify-between gap-2 py-1.5 text-xs">
                        <span className="text-[var(--ink-2)]">
                          {item.label[locale === 'zh-CN' ? 'zh-CN' : 'en']}
                        </span>
                        <div className="flex shrink-0 items-center gap-1">
                          {item.keys.map((k) => (
                            <kbd key={k} className="weft-kbd">
                              {k}
                            </kbd>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )
            })}
          </div>
        )}
      </div>
    </Modal>
  )
}

export function ShortcutsModal() {
  const inRouter = useInRouterContext()
  if (inRouter) {
    return (
      <RouterPathnameReader>
        {(pathname) => <ShortcutsModalBody pathname={pathname} />}
      </RouterPathnameReader>
    )
  }
  const fallbackPath = typeof window !== 'undefined' ? window.location.pathname : '/'
  return <ShortcutsModalBody pathname={fallbackPath} />
}
