import type { AssetDTO, AssetRights, AssetStage, QAStatus } from '../../../api/types.gen'
import { CustomSelect } from '../../../components/ui/CustomSelect'
import { useI18n } from '../../../i18n'
import { Fold } from './Fold'

const STAGES: readonly AssetStage[] = ['spark', 'curated', 'building', 'realized', 'monetized']

type Status = Partial<Pick<AssetDTO, 'stage' | 'qa_status' | 'rights'>>

/** How far along it is, whether somebody looked at it, and who may see it. */
export function StatusFold({ asset, readOnly, onSave }: { asset: AssetDTO; readOnly: boolean; onSave: (change: Status) => void }) {
  const { t, locale } = useI18n()
  return (
    <Fold id="status" title={locale === 'zh-CN' ? '状态与授权' : 'Status and rights'} hint={t(`stage.${asset.stage}` as const)}>
      <div role="group" aria-label={t('inspector.stage')} className="weft-seg weft-seg-wide">
        {STAGES.map((stage) => <button key={stage} type="button" aria-pressed={asset.stage === stage} disabled={readOnly} onClick={() => onSave({ stage })}>{t(`stage.${stage}` as const)}</button>)}
      </div>
      <div className="weft-fold-row">
        <span>{t('inspector.qaStatus')}</span>
        <CustomSelect value={asset.qa_status} disabled={readOnly} variant="compact" className="w-40" ariaLabel={t('inspector.qaStatus')} onChange={(value) => onSave({ qa_status: value as QAStatus })}
          options={[{ value: 'approved', label: t('inspector.qaApproved') }, { value: 'pending', label: t('inspector.qaPending') }, { value: 'rejected', label: t('inspector.qaRejected') }]} />
      </div>
      <div className="weft-fold-row">
        <span>{t('inspector.rightsLabel')}</span>
        <CustomSelect value={asset.rights} disabled={readOnly} variant="compact" className="w-40" ariaLabel={t('inspector.rightsLabel')} onChange={(value) => onSave({ rights: value as AssetRights })}
          options={[{ value: 'user-private', label: t('inspector.rightsPrivate') }, { value: 'internal', label: t('inspector.rightsInternal') }, { value: 'public-eval', label: t('inspector.rightsPublicEval') }, { value: 'licensed', label: t('inspector.rightsLicensed') }]} />
      </div>
    </Fold>
  )
}
