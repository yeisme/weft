import { useState } from 'react'
import { useInRouterContext, useLocation } from 'react-router-dom'
import { Search } from 'lucide-react'
import { useI18n } from '../../i18n'
import { useM20ShellAiT } from '../../i18n/m20ShellAiCopy'
import { useUIStore } from '../../state/ui'
import { Modal } from './Modal'
import { ShortcutList } from './ShortcutList'
import type { ShortcutSectionId } from './shortcutCatalog'

function placeOf(pathname: string): ShortcutSectionId {
  if (pathname.startsWith('/music')) return 'music'
  if (pathname.startsWith('/build')) return 'build'
  return pathname === '/' || pathname.startsWith('/library') ? 'library' : 'global'
}

function Shortcuts({ pathname }: { pathname: string }) {
  const { t } = useI18n()
  const mt = useM20ShellAiT()
  const open = useUIStore((s) => s.shortcutsOpen)
  const setOpen = useUIStore((s) => s.setShortcutsOpen)
  const [words, setWords] = useState('')
  return (
    <Modal open={open} onClose={() => { setWords(''); setOpen(false) }} title={t('shortcuts.title')} widthClass="max-w-2xl">
      <label className="weft-search" data-testid="shortcuts-search-wrapper">
        <Search size={16} strokeWidth={1.9} aria-hidden="true" />
        <input type="search" value={words} onChange={(e) => setWords(e.target.value)} placeholder={mt('shortcutsFilterPlaceholder')} aria-label={mt('shortcutsFilterPlaceholder')} data-testid="shortcuts-search-input" className="weft-bare-input" />
      </label>
      <ShortcutList words={words} first={placeOf(pathname)} />
    </Modal>
  )
}

function ShortcutsHere() {
  return <Shortcuts pathname={useLocation().pathname} />
}

/** What the keyboard can do, above whatever somebody is doing. What works where they are comes first. */
export function ShortcutsModal() {
  return useInRouterContext() ? <ShortcutsHere /> : <Shortcuts pathname={window.location.pathname} />
}
