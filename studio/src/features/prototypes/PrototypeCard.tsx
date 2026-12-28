import type { PrototypeDTO } from '../../api/endpoints/prototypes'
import { Plate } from '../../components/page/Plate'
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT, type ProtoPlaybookKey } from '../../i18n/protoPlaybookCopy'
import { prototypeCardCopy } from './prototypeCardCopy'
import { PROTOTYPE_KINDS } from './prototypeKinds'
import { ScreenPicture } from './ScreenPicture'

const DEVICES: Record<string, ProtoPlaybookKey> = { desktop: 'proto.deviceDesktop', tablet: 'proto.deviceTablet', mobile: 'proto.deviceMobile' }

/** A prototype on the wall: its first screen, and under it what it is called and what it is. */
export function PrototypeCard({ item, onOpen, onMenu }: { item: PrototypeDTO; onOpen: () => void; onMenu: (at: { x: number; y: number }) => void }) {
  const t = useProtoPlaybookT()
  const { title } = prototypeCardCopy(item, useI18nStore((s) => s.locale))
  const kind = PROTOTYPE_KINDS[item.artifact_kind] ?? PROTOTYPE_KINDS.prototype
  const screens = item.screens ?? []
  const first = screens.find((screen) => screen.id === item.entry_screen_id) ?? screens[0]
  const count = screens.length || Math.max(1, item.flow?.length ?? 1)
  return (
    <Plate testId={`proto-card-${item.id}`} openTestId={`proto-open-${item.id}`} moreTestId={`proto-more-${item.id}`} name={title} onOpen={onOpen} onMenu={onMenu}
      facts={<><span>{t(kind.label)}</span><span>{t(DEVICES[item.device_type] ?? DEVICES.desktop)}</span><span>{t('proto.screensCount', { count })}</span></>}
      face={<div className="weft-plate-face weft-screens" data-shape="screen">{first ? <ScreenPicture prototypeId={item.id} screen={first} device={item.device_type} /> : <kind.Icon size={30} />}</div>} />
  )
}
