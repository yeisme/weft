import { Fragment } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AppWindow } from 'lucide-react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { getPrototype, listDesignSystems, listPrototypes, prototypeQueryKeys, type PrototypeScreenDTO } from '../../api/endpoints/prototypes'
import { PrototypesIcon, SwatchIcon } from '../../components/icons/places'
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu'
import { PROTOTYPE_KINDS } from '../../features/prototypes/prototypeKinds'
import { prototypeCardCopy } from '../../features/prototypes/prototypeCardCopy'
import { benchUrl, screenName, screenOf, screenTree, useBenchSheets } from '../../features/prototypes/screens'
import { useScreenActions } from '../../features/prototypes/useScreenActions'
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'
import { useUIStore } from '../../state/ui'
import { RailRow } from './RailRow'
import './levels.css'

/** All prototypes by name. The one that is open shows its screens, and under a screen the versions that were made of it. */
export function PrototypesRail() {
  const t = useProtoPlaybookT()
  const locale = useI18nStore((s) => s.locale)
  const zh = locale === 'zh-CN'
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [params] = useSearchParams()
  const systems = params.get('view') === 'systems'
  const here = decodeURIComponent(pathname.split('/')[2] ?? '')
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const items = useQuery({ queryKey: prototypeQueryKeys.prototypes(''), queryFn: ({ signal }) => listPrototypes({}, signal) }).data?.items ?? []
  const looks = useQuery({ queryKey: prototypeQueryKeys.designSystems, queryFn: ({ signal }) => listDesignSystems(signal) }).data?.items
  const open = useQuery({ queryKey: prototypeQueryKeys.prototype(here), queryFn: ({ signal }) => getPrototype(here, signal), enabled: Boolean(here) }).data
  const actions = useScreenActions(here)
  const menu = useContextMenu<PrototypeScreenDTO>()
  const chosen = menu.menu.data
  const screens = open?.screens ?? []
  const now = screenOf(open, params.get('screen'))
  const row = (screen: PrototypeScreenDTO, level: 1 | 2) => (
    <RailRow key={screen.id} level={level} icon={null} testId={`proto-screen-item-${screen.slug}`} label={screenName(screen, zh)} active={screen.id === now?.id}
      onClick={() => actions.open(screen.id)} onContextMenu={(e) => menu.openMenu(e, screen)} />
  )
  return (
    <>
      <div className="weft-rail-group">
        <RailRow testId="proto-rail-all" label={zh ? '全部原型' : 'All prototypes'} count={items.length} active={!here && !systems} icon={<PrototypesIcon />} onClick={() => navigate('/prototypes')} />
        <RailRow testId="proto-rail-systems" label={t('proto.tabDesignSystems')} count={looks?.length} active={systems} icon={<SwatchIcon />} onClick={() => navigate('/prototypes?view=systems')} />
      </div>
      {items.length > 0 && (
        <div className="weft-rail-group">
          <div className="weft-rail-heading"><span>{t('proto.title')}</span></div>
          {items.map((item) => {
            const { Icon } = PROTOTYPE_KINDS[item.artifact_kind] ?? PROTOTYPE_KINDS.prototype
            const inside = item.id === here && screens.length > 0
            return (
              <Fragment key={item.id}>
                <RailRow testId={`proto-rail-${item.id}`} label={prototypeCardCopy(item, locale).title} active={item.id === here && !inside} open={inside} icon={<Icon />} onClick={() => navigate(benchUrl(item.id))} />
                {inside && (
                  <div data-testid="proto-rail-screens" role="group" aria-label={zh ? '界面' : 'Screens'}>
                    {screenTree(screens).map(({ screen, versions }) => <Fragment key={screen.id}>{row(screen, 1)}{versions.map((version) => row(version, 2))}</Fragment>)}
                    {!readOnly && <button type="button" className="weft-rail-row weft-rail-extra" data-level="1" data-testid="proto-rail-new-screen" onClick={() => useBenchSheets.setState({ naming: 'new' })}><span className="weft-rail-name">{t('proto.addScreen')}…</span></button>}
                  </div>
                )}
              </Fragment>
            )
          })}
        </div>
      )}
      <ContextMenu open={menu.menu.open} x={menu.menu.x} y={menu.menu.y} onClose={menu.closeMenu} ariaLabel={chosen && screenName(chosen, zh)} testId="proto-screen-menu" items={chosen ? [
        { id: 'open', label: zh ? '打开' : 'Open', icon: <AppWindow size={16} />, onSelect: () => actions.open(chosen.id) },
        ...(readOnly ? [] : actions.menuOf(chosen, screens.length < 2)),
      ] : []} />
    </>
  )
}
