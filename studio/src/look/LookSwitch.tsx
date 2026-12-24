import { X } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { useI18nStore } from '../i18n'
import { useLookStore, type LookSurface } from './lookStore'

const SURFACES: readonly [LookSurface, string, string][] = [
  ['wall', '墙', 'Wall'], ['drawers', '抽屉柜', 'Drawers'], ['run', '运行树', 'Agent run'],
]

/** Only there while the new look is a sample: moves between its pages, and goes back to the look you know. */
export function LookSwitch() {
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const surface = useLookStore((s) => s.surface)
  const show = useLookStore((s) => s.show)
  const [params, setParams] = useSearchParams()
  const leave = () => { const next = new URLSearchParams(params); next.set('look', 'off'); setParams(next, { replace: true }) }
  return (
    <div className="look-corner">
      <div className="look-switch" role="group" aria-label={zh ? '新观感样张' : 'Sample of the new look'}>
        <span>{zh ? '样张' : 'Sample'}</span>
        {SURFACES.map(([id, cn, en]) => (
          <button key={id} type="button" aria-pressed={surface === id} onClick={() => show(id)}>{zh ? cn : en}</button>
        ))}
        <button type="button" onClick={leave} aria-label={zh ? '回到现在的样子' : 'Back to the current look'} title={zh ? '回到现在的样子' : 'Back to the current look'}><X className="h-3.5 w-3.5" /></button>
      </div>
    </div>
  )
}
