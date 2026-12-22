import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { updateProject } from '../../api/endpoints/projects'
import { formatActionError } from '../../api/errorMessage'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Field, Input } from '../../components/ui/Input'
import { Switch } from '../../components/ui/Switch'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'

interface BrandingControlsCardProps {
  project: CreatorProjectDTO
  readOnly?: boolean
  onUpdated?: () => void
}

export function BrandingStatusPill({ project }: { project?: Pick<CreatorProjectDTO, 'hide_branding'> }) {
  const { t } = useI18n()
  if (!project) return <Badge tone="neutral">—</Badge>
  return project.hide_branding
    ? <Badge tone="signal">{t('monetize.brandingHidden')}</Badge>
    : <Badge tone="ok">{t('monetize.brandingVisible')}</Badge>
}

export function BrandingControlsCard({ project, readOnly, onUpdated }: BrandingControlsCardProps) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const [footerDraft, setFooterDraft] = useState<string>()
  const [hideBranding, setHideBranding] = useState(Boolean(project.hide_branding))
  const [saving, setSaving] = useState(false)
  const customFooter = footerDraft ?? project.custom_footer ?? ''
  const disabled = readOnly || saving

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
    <div data-testid="branding-controls-card" className="flex flex-wrap items-end gap-x-4 gap-y-2.5 rounded-[var(--radius-control,10px)] border border-[var(--line)] bg-[var(--bg-well)] p-3">
      <Switch
        checked={hideBranding}
        disabled={disabled}
        ariaLabel={t('monetize.hideBranding')}
        dataTestId="branding-hide-toggle"
        onCheckedChange={(checked) => void save(checked)}
        label={t('monetize.hideBranding')}
        className="min-h-8"
      />
      <Field label={t('monetize.customFooter')} className="flex-[1_1_12rem]">
        <Input
          value={customFooter}
          disabled={disabled}
          onChange={(e) => setFooterDraft(e.target.value)}
          placeholder={t('monetize.customFooterPlaceholder')}
        />
      </Field>
      <Button size="md" variant="secondary" disabled={disabled} onClick={() => void save(hideBranding)}>
        {t('monetize.saveBranding')}
      </Button>
    </div>
  )
}
