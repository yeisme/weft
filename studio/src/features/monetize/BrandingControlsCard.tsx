import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { updateProject } from '../../api/endpoints/projects'
import { formatActionError } from '../../api/errorMessage'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { SetRow } from '../../components/page/Part'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Switch } from '../../components/ui/Switch'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'

interface BrandingControlsCardProps {
  project: CreatorProjectDTO
  readOnly?: boolean
  onUpdated?: () => void
}

/** Whether a published page of this work carries the Weft line at its foot, in words. */
export function BrandingStatus({ project }: { project?: Pick<CreatorProjectDTO, 'hide_branding'> }) {
  const { t } = useI18n()
  return <>{!project ? '—' : t(project.hide_branding ? 'monetize.brandingHidden' : 'monetize.brandingVisible')}</>
}

/** The foot of a published page: the Weft line, and words of one's own. */
export function BrandingControlsCard({ project, readOnly, onUpdated }: BrandingControlsCardProps) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const [footerDraft, setFooterDraft] = useState<string>()
  const [hideBranding, setHideBranding] = useState(Boolean(project.hide_branding))
  const [saving, setSaving] = useState(false)
  const customFooter = footerDraft ?? project.custom_footer ?? ''
  const disabled = readOnly || saving
  const footerId = `footer-${project.id}`

  async function save(nextHideBranding: boolean) {
    if (disabled) return
    setSaving(true)
    try {
      const updated = await updateProject(project.id, {
        hide_branding: nextHideBranding,
        custom_footer: customFooter.trim(),
      })
      setHideBranding(nextHideBranding)
      qc.setQueryData(queryKeys.project(project.id), updated)
      setFooterDraft(undefined)
      void qc.invalidateQueries({ queryKey: queryKeys.project(project.id) })
      void qc.invalidateQueries({ queryKey: queryKeys.projectsAll })
      onUpdated?.()
      pushToast({ tone: 'success', title: t('common.saved') })
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div data-testid="branding-controls-card">
      <SetRow name={t('monetize.hideBranding')}>
        <Switch checked={hideBranding} disabled={disabled} ariaLabel={t('monetize.hideBranding')} dataTestId="branding-hide-toggle" onCheckedChange={(checked) => void save(checked)} />
      </SetRow>
      <SetRow name={t('monetize.customFooter')} htmlFor={footerId} tall>
        <Input id={footerId} value={customFooter} disabled={disabled} onChange={(e) => setFooterDraft(e.target.value)} placeholder={t('monetize.customFooterPlaceholder')} />
        <Button disabled={disabled} onClick={() => void save(hideBranding)}>{t('monetize.saveBranding')}</Button>
      </SetRow>
    </div>
  )
}
