import { useNavigate } from 'react-router-dom'
import { DRAWERS, playbookUrl, useCards, useSuggestions, useTasteRules } from '../../features/playbook/playbookPlaces'
import { usePlaybookRoute } from '../../features/playbook/usePlaybookRoute'
import { useDeskCopy } from '../../i18n/playbookDeskCopy'
import { RailRow } from './RailRow'

/** What the playbook holds, and the cards of the kind somebody is at by name. */
export function PlaybookRail() {
  const t = useDeskCopy()
  const navigate = useNavigate()
  const { drawer, item } = usePlaybookRoute()
  const patterns = useCards('patterns').data
  const prompts = useCards('prompts').data
  const counts = { templates: undefined, patterns: patterns?.total, prompts: prompts?.total, taste: useTasteRules().data?.total, inbox: useSuggestions().data?.total }
  const cards = (drawer === 'prompts' ? prompts : drawer === 'patterns' ? patterns : undefined)?.items ?? []
  const { Icon } = DRAWERS.find(({ id }) => id === drawer)!
  return (
    <>
      <div className="weft-rail-group">
        {DRAWERS.map(({ id, Icon: Sign }) => <RailRow key={id} testId={`pb-rail-${id}`} label={t(id)} count={counts[id]} icon={<Sign />} active={id === drawer && !item} onClick={() => navigate(playbookUrl(id))} />)}
      </div>
      {cards.length > 0 && (
        <div className="weft-rail-group">
          <div className="weft-rail-heading"><span>{t(drawer)}</span></div>
          {cards.map((card) => <RailRow key={card.id} testId={`pb-rail-${card.slug}`} label={card.title} icon={<Icon />} active={item === card.slug} onClick={() => navigate(playbookUrl(drawer, card.slug))} />)}
        </div>
      )}
    </>
  )
}
