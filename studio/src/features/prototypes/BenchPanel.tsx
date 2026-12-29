import type { PointerEvent, ReactNode } from 'react'
import { Kinds } from '../../components/page/PageBar'
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'
import { PANEL_WIDTH, type BenchLayout } from './workbenchLayout'

export type PanelTab = 'change' | 'check' | 'tweak' | 'notes'

const STEP = 16

/** What the screen is changed with, in one column at its side. Where there is no room it lies over the picture. */
export function BenchPanel({ layout, held, tab, tweaks, notes, onTab, onHold, onResize, onHide, children }: {
  layout: BenchLayout
  /** Its edge is being dragged. */
  held: boolean
  tab: PanelTab
  tweaks: number
  notes: number
  onTab: (tab: PanelTab) => void
  onHold: (event: PointerEvent<HTMLElement>) => void
  onResize: (width: number) => void
  onHide: () => void
  children: ReactNode
}) {
  const t = useProtoPlaybookT()
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const { panel, panelWidth, panelMax } = layout
  return (
    <>
      {panel === 'over' && <button type="button" tabIndex={-1} className="weft-bench-scrim" data-testid="proto-sheet-scrim" aria-label={zh ? '收起面板' : 'Put the panel away'} onClick={onHide} />}
      <aside className="weft-bench-panel" data-testid="proto-inspector" data-place={panel} aria-label={zh ? '修改这个界面' : 'Change this screen'} style={{ width: panelWidth }}>
        {panel === 'beside' && (
          <div className="weft-bench-grip" data-testid="proto-inspector-resizer" data-held={held || undefined} role="separator" tabIndex={0} aria-orientation="vertical" aria-label={zh ? '拖动调整面板宽度' : 'Drag to resize the panel'}
            aria-valuenow={panelWidth} aria-valuemin={PANEL_WIDTH.min} aria-valuemax={panelMax} onPointerDown={onHold} onDoubleClick={() => onResize(PANEL_WIDTH.initial)}
            onKeyDown={(e) => { const by = { ArrowLeft: STEP, ArrowRight: -STEP }[e.key]; if (by) { e.preventDefault(); onResize(panelWidth + by) } }} />
        )}
        <div className="weft-bench-tabs">
          <Kinds label={zh ? '怎么改' : 'Ways to change it'} value={tab} onChange={onTab} options={[
            { value: 'change', label: t('proto.tabAgent'), testId: 'proto-insp-agent' },
            { value: 'check', label: zh ? '检查' : 'Check', testId: 'proto-insp-lint' },
            { value: 'tweak', label: t('proto.tabTweaks'), testId: 'proto-insp-tweaks', count: tweaks || undefined },
            { value: 'notes', label: t('proto.tabPins'), testId: 'proto-insp-pins', count: notes || undefined },
          ]} />
        </div>
        <div className="weft-bench-body">{children}</div>
      </aside>
    </>
  )
}
