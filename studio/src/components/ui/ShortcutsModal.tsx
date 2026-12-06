import { Keyboard } from 'lucide-react'
import { useI18n, type TranslationKey } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { Modal } from './Modal'

interface ShortcutRow {
  keys: string[]
  labelKey: TranslationKey
}

interface ShortcutSection {
  titleKey: TranslationKey
  rows: ShortcutRow[]
}

const SECTIONS: ShortcutSection[] = [
  {
    titleKey: 'shortcuts.sectionGlobal',
    rows: [
      { keys: ['⌘', 'K'], labelKey: 'shortcuts.cmdK' },
      { keys: ['⌘', 'B'], labelKey: 'nav.collapseSidebar' },
      { keys: ['?'], labelKey: 'shortcuts.help' },
      { keys: ['Esc'], labelKey: 'shortcuts.esc' },
    ],
  },
  {
    titleKey: 'shortcuts.sectionDesigner',
    rows: [
      { keys: ['⌘', 'S'], labelKey: 'shortcuts.save' },
      { keys: ['⌘', 'B'], labelKey: 'shortcuts.toggleSidebar' },
    ],
  },
  {
    titleKey: 'shortcuts.sectionVault',
    rows: [
      { keys: ['←', '→', '↑', '↓'], labelKey: 'shortcuts.vaultArrows' },
      { keys: ['Space'], labelKey: 'shortcuts.vaultSpace' },
      { keys: ['1'], labelKey: 'shortcuts.vaultApprove' },
      { keys: ['2'], labelKey: 'shortcuts.vaultReject' },
      { keys: ['3'], labelKey: 'shortcuts.vaultPending' },
      { keys: ['⌘', 'V'], labelKey: 'shortcuts.vaultPaste' },
    ],
  },
]

export function ShortcutsModal() {
  const open = useUIStore((s) => s.shortcutsOpen)
  const setOpen = useUIStore((s) => s.setShortcutsOpen)
  const { t } = useI18n()

  return (
    <Modal
      open={open}
      onClose={() => setOpen(false)}
      widthClass="max-w-lg"
      title={
        <span className="flex items-center gap-2">
          <Keyboard className="h-4 w-4 text-[var(--text-muted)]" />
          {t('shortcuts.title')}
        </span>
      }
      subtitle={t('shortcuts.subtitle')}
    >
      <div className="space-y-4 text-xs">
        {SECTIONS.map((sec) => (
          <div key={sec.titleKey} className="space-y-1.5">
            <h3 className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {t(sec.titleKey)}
            </h3>
            <div className="space-y-0.5 rounded-2xl bg-[var(--bg-elevated)]/70 p-1.5">
              {sec.rows.map((row) => (
                <div
                  key={row.labelKey}
                  className="flex items-center justify-between gap-3 rounded-xl px-3 py-2 hover:bg-[var(--bg-hover)]/50"
                >
                  <span className="text-[var(--text-secondary)]">{t(row.labelKey)}</span>
                  <div className="flex shrink-0 items-center gap-1">
                    {row.keys.map((k) => (
                      <kbd
                        key={k}
                        className="rounded-lg bg-[var(--bg-well)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--text-primary)]"
                      >
                        {k}
                      </kbd>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Modal>
  )
}
