import type { ComponentType } from 'react'
import { DecisionIcon, DeckIcon, PrototypesIcon, type PlaceIconProps } from '../../components/icons/places'
import { AppearanceIcon, SettingsIcon } from '../../components/icons/settings'
import type { ProtoPlaybookKey } from '../../i18n/protoPlaybookCopy'

export const PROTOTYPE_KINDS: Record<string, { Icon: ComponentType<PlaceIconProps>; label: ProtoPlaybookKey }> = {
  prototype: { Icon: PrototypesIcon, label: 'proto.kindPrototype' },
  deck: { Icon: DeckIcon, label: 'proto.kindDeck' },
  decision_room: { Icon: DecisionIcon, label: 'proto.kindDecisionRoom' },
  visual_kit: { Icon: AppearanceIcon, label: 'proto.kindVisualKit' },
  micro_tool: { Icon: SettingsIcon, label: 'proto.kindMicroTool' },
}
