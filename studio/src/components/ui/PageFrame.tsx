import type { ReactNode } from 'react'
import { useWindowTitle } from '../../app/windowTitle'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { NewButton, type PageMain } from '../page/NewButton'
import { PageBar } from '../page/PageBar'
import { PageSearchField, type PageSearch } from '../page/PageSearchField'
import { PageTitle, type PlaceStep } from '../page/PageTitle'
import { Slot, useSlot } from '../page/Slots'
import type { ContextMenuItem } from './ContextMenu'

export interface PageFrameProps {
  testId?: string
  /** The name of the place. It stands in the top bar, and nowhere else. */
  title?: ReactNode
  /** The same in words, for the tab of the browser, where the title is more than words. */
  words?: string
  icon?: ReactNode
  count?: number
  way?: readonly PlaceStep[]
  /** What can be done with the place itself, behind its name. */
  menu?: readonly ContextMenuItem[]
  menuLabel?: string
  /** A name that is a control of its own, such as the choice of a board. */
  place?: ReactNode
  /** Makes the field in the top bar search this page. */
  search?: PageSearch
  /** What is made here: the filled button of the window. */
  main?: PageMain
  /** Left in the line above the content: the kinds of things there are. */
  toolbar?: ReactNode
  /** Right in that line: which of them, and how they are shown. */
  actions?: ReactNode
  children: ReactNode
  noPadding?: boolean
  scrollBody?: boolean
  bottomClearance?: boolean
}

/** Every page has this shape: one name, one line of controls, and then what it is about, always at the same height. */
export function PageFrame({
  testId, title, words, icon, count, way, menu, menuLabel, place, search, main, toolbar, actions, children, noPadding = false, scrollBody = true, bottomClearance = true,
}: PageFrameProps) {
  const hasMiniPlayer = useAudioPlayerStore((s) => Boolean(s.currentTrack()) && !s.sheetOpen)
  const mainHost = useSlot('main')
  const searchHost = useSlot('search')
  useWindowTitle(words ?? (typeof title === 'string' ? title : undefined), 2)

  const foot = bottomClearance ? `weft-stage-scroll ${hasMiniPlayer ? 'pb-40' : 'pb-24'}` : noPadding ? '' : 'pb-5'
  const line = toolbar || actions || (main && !mainHost) || (search && !searchHost)
  const id = (part: string) => (testId ? `${testId}-${part}` : `page-frame-${part}`)

  return (
    <div data-testid={testId} className="weft-canvas weft-page">
      {(place || title) && <Slot name="name">{place ? <h1 className="weft-place">{place}</h1> : <PageTitle name={title} icon={icon} count={count} way={way} menu={menu} menuLabel={menuLabel} />}</Slot>}
      {search && searchHost && <Slot name="search"><PageSearchField {...search} /></Slot>}
      {main && mainHost && <Slot name="main"><NewButton {...main} /></Slot>}
      {line && (
        <PageBar testId={id('toolbar')} left={<>{toolbar}{search && !searchHost && <PageSearchField {...search} />}</>}
          right={(actions || (main && !mainHost)) && <>{actions}{main && !mainHost && <NewButton {...main} />}</>} />
      )}
      <div data-testid={id('body')} className={`${scrollBody ? 'min-h-0 flex-1 overflow-y-auto' : 'flex min-h-0 flex-1 flex-col overflow-hidden'} ${noPadding ? '' : 'px-4 pt-1 md:px-6'} ${foot}`.trim()}>
        {children}
      </div>
    </div>
  )
}
