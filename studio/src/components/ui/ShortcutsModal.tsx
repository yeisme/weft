import { useI18n, type TranslationKey } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { Modal } from './Modal'

const ROWS: ReadonlyArray<{ keys: string[]; labelKey: TranslationKey }> = [
  { keys: ['/', '⌘K'], labelKey: 'shortcuts.search' },
  { keys: ['⌘P'], labelKey: 'shortcuts.palette' },
  { keys: ['⌘N'], labelKey: 'shortcuts.capture' },
  { keys: ['↑', '↓', '←', '→'], labelKey: 'shortcuts.navigate' },
  { keys: ['Space'], labelKey: 'shortcuts.quickLook' },
  { keys: ['1–5'], labelKey: 'shortcuts.rate' },
  { keys: ['⌘B'], labelKey: 'shortcuts.sidebar' },
  { keys: ['I'], labelKey: 'shortcuts.inspector' },
  { keys: ['⌘J'], labelKey: 'shortcuts.aiDock' },
  { keys: ['⌘Z'], labelKey: 'shortcuts.undo' },
  { keys: ['?'], labelKey: 'shortcuts.help' },
]

export function ShortcutsModal() {
  const { t } = useI18n()
  const open = useUIStore((s) => s.shortcutsOpen)
  const setOpen = useUIStore((s) => s.setShortcutsOpen)

  return (
    <Modal open={open} onClose={() => setOpen(false)} title={t('shortcuts.title')} widthClass="max-w-sm">
      <div className="divide-y divide-[var(--line)]">
        {ROWS.map((row) => (
          <div key={row.labelKey} className="flex items-center justify-between py-2 text-xs">
            <span className="text-[var(--ink-2)]">{t(row.labelKey)}</span>
            <div className="flex items-center gap-1">
              {row.keys.map((k) => (
                <kbd
                  key={k}
                  className="rounded-[4px] border border-[var(--line)] bg-[var(--bg-rail)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink)]"
                >
                  {k}
                </kbd>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Modal>
  )
}
