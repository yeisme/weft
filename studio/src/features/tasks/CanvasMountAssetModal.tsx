import { useState } from 'react'
import { AssetChooser } from '../../components/page/AssetChooser'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'
import { useCanvasCopyT } from './canvasCopy'

/** The library as pictures, to put as many of them on the board as one likes. */
export function CanvasMountAssetModal({ onChosen, onClose }: { onChosen: (ids: string[]) => void; onClose: () => void }) {
  const { t } = useI18n()
  const ct = useCanvasCopyT()
  const [chosen, setChosen] = useState<string[]>([])
  return (
    <Modal open onClose={onClose} title={ct('placeMany')} widthClass="max-w-2xl">
      <div data-testid="canvas-mount-asset-modal"><AssetChooser chosen={chosen} onChange={setChosen} /></div>
      <div className="mt-4 flex justify-end gap-2">
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button variant="primary" disabled={!chosen.length} data-testid="canvas-mount-asset-done" onClick={() => { onChosen(chosen); onClose() }}>{chosen.length > 1 ? ct('placeCount', { count: chosen.length }) : ct('placeMany')}</Button>
      </div>
    </Modal>
  )
}
