import { RotateCcw, X } from 'lucide-react'
import { TrashGlyph } from '../../../components/icons/places'
import { useDockStack } from '../../../components/ui/useDockStack'
import { useI18n } from '../../../i18n'

/** What can be done with several things from the trash. It keeps clear of the Agent's box. */
export function TrashDockBar({ count, onPutBack, onDestroy, onClear }: { count: number; onPutBack: () => void; onDestroy: () => void; onClear: () => void }) {
  const zh = useI18n().locale === 'zh-CN'
  const { batchDock } = useDockStack({ floatingAgentVisible: true })
  return (
    <div className={`pointer-events-none absolute inset-x-0 flex justify-center px-4 ${batchDock.className}`}>
      <div className="weft-pick-bar" data-testid="trash-dock-bar" role="toolbar" aria-label={zh ? '选中的内容' : 'Selection'}>
        <span className="weft-pick-count">{zh ? `已选 ${count} 项` : `${count} selected`}</span>
        <button type="button" className="weft-tool" onClick={onPutBack}><RotateCcw className="h-4 w-4" /><span>{zh ? '放回原处' : 'Put back'}</span></button>
        <button type="button" className="weft-tool" data-danger="" onClick={onDestroy}><TrashGlyph size={16} /><span>{zh ? '永久删除' : 'Delete for good'}</span></button>
        <button type="button" className="weft-icon-btn" aria-label={zh ? '取消选择' : 'Clear the selection'} onClick={onClear}><X size={15} /></button>
      </div>
    </div>
  )
}
