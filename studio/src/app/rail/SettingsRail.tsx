import { useQuery } from '@tanstack/react-query'
import { useLocation, useNavigate } from 'react-router-dom'
import { runtimeQuery } from '../../api/endpoints/sync'
import { SETTINGS, settingsAt, settingsUrl } from '../../features/settings/sections'
import { useI18n } from '../../i18n'
import { RailRow } from './RailRow'

/** The parts of the settings. The number is how many conflicts wait for a decision. */
export function SettingsRail() {
  const zh = useI18n().locale === 'zh-CN'
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const here = settingsAt(pathname)?.id ?? 'appearance'
  const conflicts = useQuery({ ...runtimeQuery, retry: false }).data?.open_conflicts
  return SETTINGS.map((group) => (
    <div key={group.id} className="weft-rail-group">
      <div className="weft-rail-heading"><span>{zh ? group.name.zh : group.name.en}</span></div>
      {group.sections.map(({ id, name, Icon }) => (
        <RailRow key={id} testId={`settings-rail-${id}`} label={zh ? name.zh : name.en} active={id === here} count={id === 'conflicts' ? conflicts : undefined} icon={<Icon />} onClick={() => navigate(settingsUrl(id))} />
      ))}
    </div>
  ))
}
