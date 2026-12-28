import { createContext, useContext, type ReactNode } from 'react'
import type { PageMain } from '../../components/page/NewButton'
import type { PlaceStep } from '../../components/page/PageTitle'
import { Sheet } from '../../components/page/Part'
import { PageFrame } from '../../components/ui/PageFrame'
import { useI18n } from '../../i18n'
import { settingsInfo, type SettingsId } from './sections'

/** The way back to the list of the settings, where they do not stand in a side bar. */
export const SettingsWay = createContext<readonly PlaceStep[]>([])

/** One part of the settings: its name in the top bar, a sentence about it and its tools in the line below, and then its lines. */
export function SettingsSection({ id, main, toolbar, actions, wide = false, children }: {
  id: SettingsId
  /** What is made here, such as a new agent. */
  main?: PageMain
  /** Instead of the sentence, where there are several views. */
  toolbar?: ReactNode
  actions?: ReactNode
  wide?: boolean
  children: ReactNode
}) {
  const zh = useI18n().locale === 'zh-CN'
  const { name, about } = settingsInfo(id)
  const way = useContext(SettingsWay)
  return (
    <PageFrame testId={`settings-${id}`} title={zh ? name.zh : name.en} way={way} main={main} actions={actions}
      toolbar={toolbar ?? <p className="weft-page-about">{zh ? about.zh : about.en}</p>}>
      <Sheet narrow={!wide}>{children}</Sheet>
    </PageFrame>
  )
}
