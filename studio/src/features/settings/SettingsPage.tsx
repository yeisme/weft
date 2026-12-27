import { Fragment, useMemo, useState, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { PageSearchField } from '../../components/page/PageSearchField'
import { Part, Sheet } from '../../components/page/Part'
import { Slot, useSlot } from '../../components/page/Slots'
import { useIsMobile } from '../../app/useIsMobile'
import { PageFrame } from '../../components/ui/PageFrame'
import { useI18n } from '../../i18n'
import { AgentSettings, ConnectionSettings, ExtensionSettings, ModelSettings, ResearchSettings, RuleSettings, SkillSettings } from './agentSections'
import { AppearanceSettings } from './AppearanceSettings'
import { AccountSettings, ConflictSettings, DeviceSettings, RuntimeSettings } from './deviceSections'
import { findSettings } from './findSettings'
import { SETTINGS, settingsAt, settingsInfo, settingsUrl, type SettingsId, type SettingsInfo } from './sections'
import { SettingsWay } from './SettingsSection'
import { ShortcutSettings } from './ShortcutSettings'
import './settings.css'

const BODY: Record<SettingsId, ReactNode> = {
  appearance: <AppearanceSettings />, shortcuts: <ShortcutSettings />,
  agents: <AgentSettings />, models: <ModelSettings />, skills: <SkillSettings />, research: <ResearchSettings />, rules: <RuleSettings />,
  connections: <ConnectionSettings />, extensions: <ExtensionSettings />,
  account: <AccountSettings />, devices: <DeviceSettings />, conflicts: <ConflictSettings />, runtime: <RuntimeSettings />,
}

function SettingsLine({ section, name, under }: { section: SettingsInfo; name: string; under: string }) {
  const navigate = useNavigate()
  return (
    <div className="weft-line" data-tall="">
      <section.Icon size={20} className="flex-none text-[var(--ink-2)]" />
      <div className="weft-line-words">
        <button type="button" className="weft-line-reach" data-testid={`settings-open-${section.id}`} onClick={() => navigate(settingsUrl(section.id))}>{name}</button>
        <small>{under}</small>
      </div>
      <ChevronRight size={15} className="flex-none text-[var(--ink-3)]" aria-hidden="true" />
    </div>
  )
}

/** Everything that can be set, in one place. The side bar has the parts; on a phone they are a page of their own. */
export function SettingsPage() {
  const zh = useI18n().locale === 'zh-CN'
  const phone = useIsMobile()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [words, setWords] = useState('')
  const found = useMemo(() => findSettings(words, zh), [words, zh])
  const searchHost = useSlot('search')
  const here = settingsAt(pathname) ?? (phone ? undefined : settingsInfo('appearance'))
  const title = zh ? '设置' : 'Settings'
  const way = useMemo(() => (phone ? [{ id: 'settings', label: title, onClick: () => navigate('/settings') }] : []), [navigate, phone, title])

  // Looking for something ends when a part is opened, by whatever means.
  const [seen, setSeen] = useState(pathname)
  if (seen !== pathname) {
    setSeen(pathname)
    setWords('')
  }

  return (
    <>
      {searchHost && <Slot name="search"><PageSearchField value={words} onChange={setWords} label={zh ? '搜设置' : 'Search settings'} testId="settings-search" /></Slot>}
      {words.trim() ? (
        <PageFrame testId="settings-found" title={title}>
          <Sheet narrow>
            {found.length ? found.map((item) => <SettingsLine key={`${item.section}-${item.name}`} section={settingsInfo(item.section)} name={item.name} under={item.under} />)
              : <p className="weft-part-none" role="status">{zh ? `没有找到「${words.trim()}」。换个说法试试，比如「主题」「密钥」「同步」。` : `Nothing found for “${words.trim()}”. Try “theme”, “key” or “sync”.`}</p>}
          </Sheet>
        </PageFrame>
      ) : here ? <SettingsWay.Provider value={way}><Fragment key={here.id}>{BODY[here.id]}</Fragment></SettingsWay.Provider> : (
        <PageFrame testId="settings-index" title={title}>
          <Sheet narrow>
            {SETTINGS.map((group) => (
              <Part key={group.id} name={zh ? group.name.zh : group.name.en}>
                {group.sections.map((section) => <SettingsLine key={section.id} section={section} name={zh ? section.name.zh : section.name.en} under={zh ? section.about.zh : section.about.en} />)}
              </Part>
            ))}
          </Sheet>
        </PageFrame>
      )}
    </>
  )
}
