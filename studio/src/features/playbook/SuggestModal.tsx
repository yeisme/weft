import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { playbookQueryKeys, triggerDistill } from '../../api/endpoints/playbook'
import { AssetChooser } from '../../components/page/AssetChooser'
import { Say } from '../../components/page/Part'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { useI18nStore } from '../../i18n'
import { useDeskCopy } from '../../i18n/playbookDeskCopy'
import { useUIStore } from '../../state/ui'

/** Makes a card and a prompt out of the assets that are chosen, and leaves them in the inbox. */
export function SuggestModal({ onClose, onMade }: { onClose: () => void; onMade: () => void }) {
  const t = useDeskCopy()
  const locale = useI18nStore((s) => s.locale)
  const qc = useQueryClient()
  const [chosen, setChosen] = useState<string[]>([])
  const suggest = useMutation({
    mutationFn: () => triggerDistill({ asset_ids: chosen, locale }),
    onSuccess: ({ total }) => {
      void qc.invalidateQueries({ queryKey: playbookQueryKeys.inbox('pending') })
      useUIStore.getState().pushToast({ tone: 'success', title: t('suggested').replace('{n}', String(total)) })
      onMade()
    },
  })
  return (
    <Modal open onClose={onClose} title={t('suggest')} subtitle={t('suggestAbout')} widthClass="max-w-2xl">
      <div data-testid="pb-suggest-modal">
        <AssetChooser chosen={chosen} onChange={setChosen} />
        {suggest.isError && <div className="mt-3"><Say tone="bad" role="alert">{t('writeError')}</Say></div>}
        <div className="mt-4 flex items-center justify-end gap-2">
          <Button onClick={onClose}>{t('cancel')}</Button>
          <Button variant="primary" data-testid="pb-suggest-submit" disabled={!chosen.length} loading={suggest.isPending} onClick={() => suggest.mutate()}>{t('suggestGo')}{chosen.length > 0 && ` · ${chosen.length}`}</Button>
        </div>
      </div>
    </Modal>
  )
}
