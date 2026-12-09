import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { handleProGateError, licenseQuery } from '../../api/endpoints/license'
import { updateProject } from '../../api/endpoints/projects'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'

interface BrandingControlsCardProps {
  project: CreatorProjectDTO
  readOnly?: boolean
  onUpdated?: () => void
}

export function BrandingStatusPill() {
  const { t } = useI18n()
  const openAuthModal = useUIStore((s) => s.openAuthModal)
  const { data } = useQuery(licenseQuery)
  if (!data?.limits) return null
  if (data.pro_active && data.limits.white_label_branding) {
    return <Badge tone="ok">{t('monetize.proWhiteLabelActive')}</Badge>
  }
  return (
    <button type="button" onClick={() => openAuthModal('license', 'white_label_branding')}
      className="cursor-pointer rounded-full border border-[var(--line)] bg-[var(--bg-well)] px-2 py-0.5 text-[11px] text-[var(--ink-2)] hover:text-[var(--star)]">
      {t('monetize.freeBrandingStatus')}
    </button>
  )
}

export function BrandingControlsCard({ project, readOnly, onUpdated }: BrandingControlsCardProps) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const openAuthModal = useUIStore((s) => s.openAuthModal)
  const license = useQuery(licenseQuery)
  const canWhiteLabel = Boolean(license.data?.pro_active && license.data.limits?.white_label_branding)
  const [footerDraft, setFooterDraft] = useState<string>()
  const [hideBranding, setHideBranding] = useState(Boolean(project.hide_branding))
  const [saving, setSaving] = useState(false)
  const customFooter = footerDraft ?? project.custom_footer ?? ''
  const disabled = readOnly || saving

  async function save(nextHideBranding: boolean) {
    if (disabled) return
    if (!canWhiteLabel) {
      openAuthModal('license', 'white_label_branding')
      return
    }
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
      if (handleProGateError(err, openAuthModal, 'white_label_branding')) return
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div data-testid="branding-controls-card" className="flex flex-wrap items-end gap-x-4 gap-y-2 rounded-[10px] border border-[var(--line)] bg-[var(--bg-well)] p-2.5">
      <label className="inline-flex min-h-8 items-center gap-2 text-[11px] font-medium">
        <input type="checkbox" role="switch" checked={hideBranding} disabled={disabled}
          aria-label={t('monetize.hideBranding')} aria-checked={hideBranding} data-testid="branding-hide-toggle"
          onChange={(e) => void save(e.target.checked)}
          className="peer sr-only" />
        <span aria-hidden="true" className="relative h-4 w-7 rounded-full bg-[var(--ink-3)] after:absolute after:left-0.5 after:top-0.5 after:size-3 after:rounded-full after:bg-[var(--bg-surface)] after:transition-transform peer-checked:bg-[var(--signal)] peer-checked:after:translate-x-3 peer-focus-visible:outline-2 peer-focus-visible:outline-[var(--signal)] peer-disabled:opacity-50" />
        {t('monetize.hideBranding')}
        {canWhiteLabel === false && <Badge tone="star">Pro</Badge>}
      </label>
      <label className="grid min-w-0 flex-[1_1_12rem] gap-1 text-[11px] text-[var(--ink-2)]">
        {t('monetize.customFooter')}
        <input value={customFooter} disabled={disabled}
          onChange={(e) => setFooterDraft(e.target.value)}
          placeholder={t('monetize.customFooterPlaceholder')}
          className="h-8 w-full rounded-[7px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 text-xs focus-visible:outline-[var(--signal)]" />
      </label>
      <Button size="sm" variant="secondary" disabled={disabled} onClick={() => void save(hideBranding)}>
        {t('monetize.saveBranding')}
      </Button>
    </div>
  )
}
