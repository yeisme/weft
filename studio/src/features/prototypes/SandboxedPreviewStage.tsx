import { useLayoutEffect, useRef, useState } from 'react'
import { ShieldAlert, TriangleAlert } from 'lucide-react'
import type { DesignSystemDTO, PrototypeScreenDTO, ScreenObservationDTO } from '../../api/endpoints/prototypes'
import { Say } from '../../components/page/Part'
import { EmptyState } from '../../components/ui/EmptyState'
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'
import { useUIStore } from '../../state/ui'
import { ProtoPinComposer } from './ProtoPinComposer'
import { usePreviewFrame, type PressedElement, type PreviewState } from './usePreviewFrame'
import { fitDevice, type Device } from './workbenchLayout'

export interface NewNote {
  selector: string
  element_label: string
  x_pct: number
  y_pct: number
  body: string
}

export interface SandboxedPreviewStageProps {
  prototypeId: string
  screen: PrototypeScreenDTO
  designSystem?: DesignSystemDTO
  device: Device
  previewState: PreviewState
  /** Pressing something in the picture writes a note about it. */
  notes: boolean
  /** It has the whole window to itself. */
  playing: boolean
  tweaks: Record<string, unknown>
  spot?: { selector: string; seq: number } | null
  /** The edge of the panel is being dragged: the frame must not swallow the pointer. */
  dragging?: boolean
  onNavigateSlug: (slug: string) => void
  onCreateNote: (note: NewNote) => void
  onSeen: (seen: ScreenObservationDTO) => void
}

/** The room there is, both ways. */
function useRoom() {
  const ref = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const measure = () => setRoom((was) => (was.width === el.clientWidth && was.height === el.clientHeight ? was : { width: el.clientWidth, height: el.clientHeight }))
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    measure()
    return () => watch.disconnect()
  }, [])
  return [ref, room] as const
}

/** The screen as it runs, as wide as the thing it is made for. Nothing stands around it. */
export function SandboxedPreviewStage({ prototypeId, screen, designSystem, device, previewState, notes, playing, tweaks, spot, dragging = false, onNavigateSlug, onCreateNote, onSeen }: SandboxedPreviewStageProps) {
  const t = useProtoPlaybookT()
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const [ref, room] = useRoom()
  const size = fitDevice(device, room)
  const [pressed, setPressed] = useState<PressedElement | null>(null)
  const { frame, cap } = usePreviewFrame({ prototypeId, screen, system: designSystem, device, state: previewState, notes, tweaks, spot, onNavigate: onNavigateSlug, onPress: setPressed, onSeen })
  const stopped = cap.data?.stripped_external_scripts ?? 0
  const writing = notes ? pressed : null

  const askAgent = (words: string) => {
    if (!pressed) return
    const { width, height, fontSize } = pressed.styles ?? {}
    const measures = width && height ? ` [${width}×${height}, font ${fontSize || ''}]` : ''
    const note = words || (zh ? '改进这个元素的样式和可读性' : 'Improve this element styling and accessibility')
    useUIStore.getState().writeToAgent(`${zh ? `修改界面「${screen.title}」里的元素` : `On screen "${screen.title}", edit element`} \`${pressed.selector}\`${measures}: ${note}${pressed.outerHTML ? `\nHTML: ${pressed.outerHTML}` : ''}`)
    setPressed(null)
  }

  return (
    <div data-testid="proto-preview-stage" className="weft-stage" data-playing={playing || undefined}>
      {stopped > 0 && !playing && <Say tone="warn" icon={<ShieldAlert size={16} />} testId="proto-stopped">{t('proto.strippedWarn', { count: stopped })}</Say>}
      <div ref={ref} className="weft-stage-room">
        <div className="weft-device-box" style={{ width: size.width * size.scale, height: size.height * size.scale }}>
          <div className="weft-device" data-device={device}>
            {cap.isError ? (
              <EmptyState variant="error" fill icon={<TriangleAlert size={26} strokeWidth={1.6} />} title={zh ? '画面没有打开' : 'The screen did not open'} body={cap.error instanceof Error ? cap.error.message : undefined}
                action={{ label: zh ? '再试一次' : 'Try again', onClick: () => void cap.refetch() }} />
            ) : cap.data ? (
              <iframe ref={frame} key={cap.data.url} data-testid="proto-sandbox-iframe" title={screen.title} src={cap.data.url} sandbox="allow-scripts" referrerPolicy="no-referrer"
                style={{ width: size.width, height: size.height, transform: size.scale === 1 ? undefined : `scale(${size.scale})`, pointerEvents: dragging ? 'none' : undefined }} />
            ) : null}
          </div>
          {writing && (
            <ProtoPinComposer key={`${writing.selector}-${writing.xPct}-${writing.yPct}`} element={writing} onAskAgent={askAgent} onCancel={() => setPressed(null)}
              onSave={(body) => { onCreateNote({ selector: writing.selector, element_label: writing.label, x_pct: writing.xPct, y_pct: writing.yPct, body }); setPressed(null) }} />
          )}
        </div>
      </div>
    </div>
  )
}
