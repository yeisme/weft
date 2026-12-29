import type { ReactNode } from 'react'
import { AppWindow, GitBranch, MessageSquarePlus, Monitor, Play, Plus, SlidersHorizontal, Smartphone, Tablet } from 'lucide-react'
import type { PrototypeScreenDTO } from '../../api/endpoints/prototypes'
import { Choice, Kinds } from '../../components/page/PageBar'
import { ToolMenu, ViewMenu } from '../../components/page/PageTools'
import type { ContextMenuItem } from '../../components/ui/ContextMenu'
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT, type ProtoPlaybookKey } from '../../i18n/protoPlaybookCopy'
import { screenName, screenTree, useBenchSheets } from './screens'
import type { PreviewState } from './usePreviewFrame'
import type { Device } from './workbenchLayout'

export type BenchView = 'picture' | 'source' | 'versions'

const DEVICES = [
  { id: 'desktop', key: 'proto.deviceDesktop', Icon: Monitor }, { id: 'tablet', key: 'proto.deviceTablet', Icon: Tablet }, { id: 'mobile', key: 'proto.deviceMobile', Icon: Smartphone },
] as const
const STATES: readonly { id: PreviewState; key: ProtoPlaybookKey }[] = [
  { id: 'default', key: 'proto.stateDefault' }, { id: 'loading', key: 'proto.stateLoading' }, { id: 'empty', key: 'proto.stateEmpty' }, { id: 'error', key: 'proto.stateError' },
]

/** Which screen it is, and the three ways to look at it. */
export function BenchPlace({ screens, screen, view, versions, unsaved, readOnly, menuOf, onOpen, onView }: {
  screens: readonly PrototypeScreenDTO[]
  screen: PrototypeScreenDTO
  view: BenchView
  versions: number
  /** The source was written in and not saved. */
  unsaved: boolean
  readOnly: boolean
  menuOf: (screen: PrototypeScreenDTO, only: boolean) => ContextMenuItem[]
  onOpen: (id: string) => void
  onView: (view: BenchView) => void
}) {
  const t = useProtoPlaybookT()
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const item = (one: PrototypeScreenDTO, icon: ReactNode): ContextMenuItem => ({ id: one.slug, label: screenName(one, zh), icon, checked: one.id === screen.id, onSelect: () => onOpen(one.id) })
  const mine = readOnly ? [] : menuOf(screen, screens.length < 2).filter((entry) => !entry.divider)
  return (
    <>
      <span className="weft-bench-which">
        <ToolMenu name="screen" chevron testId="proto-screen-picker" menuTestId="proto-screen-picker-menu" label={zh ? '界面' : 'Screen'} text={screenName(screen, zh)} icon={screen.parent_screen_id ? <GitBranch size={16} strokeWidth={1.8} /> : <AppWindow size={16} strokeWidth={1.8} />}
          items={[
            ...screenTree(screens).flatMap(({ screen: one, versions: made }) => [item(one, <AppWindow size={16} />), ...made.map((version) => item(version, <GitBranch size={16} />))]),
            ...(readOnly ? [] : [{ id: 'line', divider: true }, { id: 'new', label: `${t('proto.addScreen')}…`, icon: <Plus size={16} />, onSelect: () => useBenchSheets.setState({ naming: 'new' }) }]),
            ...(mine.length ? [{ id: 'line-mine', divider: true }, ...mine] : []),
          ]} />
      </span>
      <span className="weft-page-rule" />
      <Kinds label={zh ? '怎么看' : 'How to look at it'} value={view} onChange={onView} options={[
        { value: 'picture', label: zh ? '画面' : 'Screen', testId: 'proto-view-picture' },
        { value: 'source', label: unsaved ? (zh ? '源码 · 没保存' : 'Code · unsaved') : t('proto.tabCode'), testId: 'proto-insp-code' },
        { value: 'versions', label: zh ? '版本' : 'Versions', count: versions || undefined, testId: 'proto-view-versions' },
      ]} />
    </>
  )
}

/** How the picture is shown and what is done on it. Where there is little room all of it stands in one menu. */
export function BenchTools({ roomy, narrow, picture, device, state, size, notes, panel, readOnly, onDevice, onState, onNotes, onPlay, onPanel }: {
  roomy: boolean
  narrow: boolean
  /** The picture is what is being looked at. Without it only the panel's button is left. */
  picture: boolean
  device: Device
  state: PreviewState
  size?: string
  notes: boolean
  panel: boolean
  readOnly: boolean
  onDevice: (device: Device) => void
  onState: (state: PreviewState) => void
  onNotes: () => void
  onPlay: () => void
  onPanel: () => void
}) {
  const t = useProtoPlaybookT()
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const devices = DEVICES.map(({ id, key, Icon }) => ({ id, label: t(key), Icon }))
  const states = STATES.map(({ id, key }): ContextMenuItem => ({ id, label: t(key), checked: id === state, onSelect: () => onState(id) }))
  const note = { id: 'notes', label: t('proto.pinMode'), icon: <MessageSquarePlus size={16} />, checked: notes, onSelect: onNotes }
  const play = { id: 'play', label: t('proto.playMode'), icon: <Play size={16} />, onSelect: onPlay }
  return (
    <>
      {picture && (narrow ? (
        <ViewMenu label={zh ? '显示' : 'Shown as'} testId="proto-look" menuTestId="proto-look-menu" value={device} options={devices} onChange={onDevice}
          more={[{ id: 'line-state', divider: true }, ...states, { id: 'line-do', divider: true }, ...(readOnly ? [] : [note]), play]} />
      ) : (
        <>
          {size && roomy && <span className="weft-page-about mr-2 tabular-nums" data-testid="proto-live-dims">{size}</span>}
          {roomy ? <Choice label={zh ? '在哪里看' : 'Seen on'} value={device} onChange={onDevice} options={devices.map(({ id, label }) => ({ value: id, label, testId: `proto-device-${id}` }))} />
            : <ViewMenu label={zh ? '在哪里看' : 'Seen on'} testId="proto-look" value={device} options={devices} onChange={onDevice} />}
          <ToolMenu name="state" chevron testId="proto-state" menuTestId="proto-state-menu" label={zh ? '状态' : 'State'} text={t(STATES.find(({ id }) => id === state)!.key)} icon={null} items={states} />
          <span className="weft-page-rule" />
          {!readOnly && <button type="button" className="weft-tool" data-testid="proto-pin-mode-btn" aria-pressed={notes} title={t('proto.pinMode')} onClick={onNotes}><MessageSquarePlus size={16} strokeWidth={1.8} /><span>{t('proto.tabPins')}</span></button>}
          <button type="button" className="weft-tool" data-testid="proto-play-mode-btn" onClick={onPlay}><Play size={16} strokeWidth={1.8} /><span>{t('proto.playMode')}</span></button>
        </>
      ))}
      <button type="button" className="weft-tool" data-testid="proto-toggle-inspector-btn" aria-pressed={panel} title={zh ? '显示或收起右边的面板' : 'Show or hide the panel'} onClick={onPanel}><SlidersHorizontal size={16} strokeWidth={1.8} /><span>{t('proto.tabAgent')}</span></button>
    </>
  )
}
