import type { ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { PageMain } from '../../components/page/NewButton'
import { PageFrame } from '../../components/ui/PageFrame'
import { Tooltip } from '../../components/ui/Tooltip'
import { useDeskCopy } from '../../i18n/playbookDeskCopy'
import { useUIStore } from '../../state/ui'
import { Tags, useCardMenu, useFacts, type Card, type CardActs } from './CardParts'
import type { DeskRoute } from './usePlaybookRoute'

export interface OpenCard<T extends Card> {
  card: T
  route: DeskRoute
  /** The cards of the list, for the way to the next one. */
  slugs: readonly string[]
  acts: CardActs
}

/** One card, open to be read and used. Its name stands in the top bar with everything that can be done to it behind it. */
export function CardPage({ card, route, slugs, acts, main, tools, testId, children }: OpenCard<Card> & { main: PageMain; tools: ReactNode; testId?: string; children: ReactNode }) {
  const t = useDeskCopy()
  const facts = useFacts()
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const itemsOf = useCardMenu(acts)
  const at = slugs.indexOf(card.slug)
  const step = (by: number) => route.open(slugs[(at + by + slugs.length) % slugs.length])
  return (
    <PageFrame testId="playbook-page" title={card.title} way={[{ id: 'playbook', label: t(route.drawer), onClick: route.close }]} menu={readOnly ? undefined : itemsOf(card)} menuLabel={card.title} main={main}
      toolbar={<p className="weft-page-about">{facts(card)}</p>}
      actions={(
        <>
          {tools}
          {at >= 0 && slugs.length > 1 && (
            <>
              <span className="weft-page-rule" aria-hidden="true" />
              <Tooltip label={t('previous')} keys={['←']} side="bottom"><button type="button" className="weft-icon-btn" aria-label={t('previous')} onClick={() => step(-1)}><ChevronLeft size={17} /></button></Tooltip>
              <Tooltip label={t('next')} keys={['→']} side="bottom"><button type="button" className="weft-icon-btn" aria-label={t('next')} onClick={() => step(1)}><ChevronRight size={17} /></button></Tooltip>
            </>
          )}
        </>
      )}>
      <article id="pb-sheet" tabIndex={-1} className="weft-sheet weft-no-ring" data-narrow="" data-testid={testId}>
        <div className="weft-lead">
          {card.summary && <p>{card.summary}</p>}
          <Tags card={card} onPick={(tag) => route.filter({ tag, ns: '' })} />
        </div>
        {children}
      </article>
    </PageFrame>
  )
}
