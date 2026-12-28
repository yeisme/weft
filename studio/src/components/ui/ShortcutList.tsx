import { useI18n } from '../../i18n'
import { useAgentT } from '../../i18n/m18AgentCopy'
import { Part } from '../page/Part'
import { SHORTCUT_CATALOG, SHORTCUT_SECTIONS, type ShortcutSectionId } from './shortcutCatalog'

/** What can be done without a mouse, by where it works. `first` is the place somebody is in. */
export function ShortcutList({ words = '', first }: { words?: string; first?: ShortcutSectionId }) {
  const { locale } = useI18n()
  const lang = locale === 'zh-CN' ? 'zh-CN' : 'en'
  const t = useAgentT()
  const wanted = words.trim().toLowerCase()
  const parts = SHORTCUT_SECTIONS.map((section) => ({
    ...section,
    items: SHORTCUT_CATALOG.filter((item) => item.section === section.id && `${item.label[lang]} ${item.keys.join(' ')}`.toLowerCase().includes(wanted)),
  })).filter((section) => section.items.length > 0).sort((a, b) => Number(b.id === first) - Number(a.id === first))
  if (!parts.length) return <p className="weft-part-none" role="status">{t('shortcutsEmpty')}</p>
  return parts.map((section) => (
    <Part key={section.id} name={t(section.titleKey)} testId={`shortcuts-section-${section.id}`}>
      {section.items.map((item) => (
        <div key={item.id} className="weft-line" data-still="">
          <span className="weft-line-name">{item.label[lang]}</span>
          <span className="weft-line-facts">{item.keys.map((key) => <kbd key={key} className="weft-kbd">{key}</kbd>)}</span>
        </div>
      ))}
    </Part>
  ))
}
