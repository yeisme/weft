import { useQuery } from '@tanstack/react-query'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { listDesignSystems, listPrototypes, prototypeQueryKeys } from '../../api/endpoints/prototypes'
import { PrototypesIcon, SwatchIcon } from '../../components/icons/places'
import { PROTOTYPE_KINDS } from '../../features/prototypes/prototypeKinds'
import { prototypeCardCopy } from '../../features/prototypes/prototypeCardCopy'
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'
import { RailRow } from './RailRow'

/** All prototypes by name, so that somebody at the bench gets from one to the next. */
export function PrototypesRail() {
  const t = useProtoPlaybookT()
  const locale = useI18nStore((s) => s.locale)
  const zh = locale === 'zh-CN'
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const systems = useSearchParams()[0].get('view') === 'systems'
  const items = useQuery({ queryKey: prototypeQueryKeys.prototypes(''), queryFn: ({ signal }) => listPrototypes({}, signal) }).data?.items ?? []
  const looks = useQuery({ queryKey: prototypeQueryKeys.designSystems, queryFn: ({ signal }) => listDesignSystems(signal) }).data?.items
  const here = decodeURIComponent(pathname.split('/')[2] ?? '')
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
            return <RailRow key={item.id} testId={`proto-rail-${item.id}`} label={prototypeCardCopy(item, locale).title} active={item.id === here} icon={<Icon />} onClick={() => navigate(`/prototypes/${item.id}`)} />
          })}
        </div>
      )}
    </>
  )
}
