import {TemplatesPage} from './TemplatesPage'
import { Desk } from './Desk'
import { InboxPage } from './InboxPage'
import { TastePage } from './TastePage'
import { usePlaybookRoute } from './usePlaybookRoute'

/** What was learnt and is used again: how things are done, prompts with gaps, taste, and what Weft suggests to keep. */
export function PlaybookPage() {
  const route = usePlaybookRoute()
  if(route.drawer==='templates')return <TemplatesPage/>
  if (route.drawer === 'taste') return <TastePage />
  if (route.drawer === 'inbox') return <InboxPage onSuggested={() => route.switchDrawer('inbox')} />
  return <Desk key={route.drawer} route={route} />
}
