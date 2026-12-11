import { useMemo, useState } from 'react'
import { Keyboard, Search } from 'lucide-react'
import { useI18n } from '../../i18n'
import { useAgentT } from '../../i18n/m18AgentCopy'
import { useUIStore } from '../../state/ui'
import { EmptyState } from './EmptyState'
import { Modal } from './Modal'
import { SHORTCUT_CATALOG, SHORTCUT_SECTIONS } from './shortcutCatalog'

export function ShortcutsModal() {
  const { locale, t } = useI18n()
  const agentT = useAgentT()
  const open = useUIStore((s) => s.shortcutsOpen)
  const setOpen = useUIStore((s) => s.setShortcutsOpen)
  const [query, setQuery] = useState('')

  const normalized = query.trim().toLowerCase()

  const filteredSections = useMemo(() => {
    return SHORTCUT_SECTIONS.map((sec) => {
      const items = SHORTCUT_CATALOG.filter((item) => {
        if (item.section !== sec.id) return false
        if (!normalized) return true
        const label = item.label[locale === 'zh-CN' ? 'zh-CN' : 'en'].toLowerCase()
        const keys = item.keys.join(' ').toLowerCase()
        return label.includes(normalized) || keys.includes(normalized)
      })
      return { ...sec, items }
    }).filter((sec) => sec.items.length > 0)
  }, [locale, normalized])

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
          className="relative flex h-8 items-center rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--bg-well)] transition-shadow focus-within:border-[var(--line-strong)] focus-within:ring-2 focus-within:ring-[var(--focus-ring)]"
        >
          <Search className="pointer-events-none ml-2.5 h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={agentT('shortcutsSearchPlaceholder')}
            aria-label={agentT('shortcutsSearchPlaceholder')}
            data-testid="shortcuts-search-input"
            className="h-full w-full bg-transparent pl-2 pr-3 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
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
            {filteredSections.map((sec) => (
              <section
                key={sec.id}
                data-testid={`shortcuts-section-${sec.id}`}
                className="space-y-1.5 rounded-[var(--radius-card)] bg-[var(--bg-well)]/60 p-3"
              >
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-3)]">
                  {agentT(sec.titleKey)}
                </h3>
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
            ))}
          </div>
        )}
      </div>
    </Modal>
  )
}
