import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Radar, Trash2, X } from 'lucide-react'
import { acpQueryKeys, listAcpAgents } from '../../api/endpoints/acp'
import {
  createResearchWatch,
  deleteResearchWatch,
  researchQueryKeys,
  updateResearchWatch,
  type ResearchSchedule,
  type ResearchTargetKind,
  type ResearchWatchDTO,
} from '../../api/endpoints/research'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Input, Textarea } from '../../components/ui/Input'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { Switch } from '../../components/ui/Switch'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { useUIStore } from '../../state/ui'
export interface ResearchWatchModalProps {
  open: boolean
  targetKind: ResearchTargetKind
  targetId: string
  defaultName?: string
  defaultUrls?: string[]
  watch?: ResearchWatchDTO | null
  readOnly?: boolean
  onClose: () => void
  onSaved?: (watch: ResearchWatchDTO) => void
  onDeleted?: (id: string) => void
}
function parseLines(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean),
    ),
  )
}
function parseKeywords(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[,，]+/)
        .map((part) => part.trim())
        .filter(Boolean),
    ),
  )
}
export function ResearchWatchModal({
  open,
  targetKind,
  targetId,
  defaultName = '',
  defaultUrls = [],
  watch = null,
  readOnly = false,
  onClose,
  onSaved,
  onDeleted,
}: ResearchWatchModalProps) {
  const { t } = useI18n()
  const { st } = useM13SpatialT()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const [name, setName] = useState(watch?.name ?? defaultName)
  const [urlsText, setUrlsText] = useState((watch?.urls ?? defaultUrls).join('\n'))
  const [keywordsText, setKeywordsText] = useState((watch?.keywords ?? []).join(', '))
  const [prompt, setPrompt] = useState(watch?.prompt ?? '')
  const [schedule, setSchedule] = useState<ResearchSchedule>(watch?.schedule ?? 'daily')
  const [agentId, setAgentId] = useState(watch?.agent_id || '')
  const [enabled, setEnabled] = useState(watch ? watch.enabled : true)
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const agentsQuery = useQuery({
    queryKey: acpQueryKeys.agents,
    queryFn: ({ signal }) => listAcpAgents(signal),
    enabled: open,
    staleTime: 30_000,
    retry: false,
  })
  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, open])
  const agentOptions = useMemo(() => {
    const enabledAgents = (agentsQuery.data?.items ?? []).filter((a) => a.enabled)
    return enabledAgents.map((a) => ({
      value: a.slug || a.id,
      label: a.name,
      badge: a.kind === 'byok' ? 'BYOK' : 'ACP',
    }))
  }, [agentsQuery.data?.items])
  const selectedAgentId = agentId || agentOptions[0]?.value || ''
  const scheduleOptions = useMemo(
    () =>
      [
        { value: 'manual' as ResearchSchedule, label: st('research.scheduleManual'), testId: 'watch-schedule-manual' },
        { value: '6h' as ResearchSchedule, label: st('research.schedule6h'), testId: 'watch-schedule-6h' },
        { value: 'daily' as ResearchSchedule, label: st('research.scheduleDaily'), testId: 'watch-schedule-daily' },
        { value: 'weekly' as ResearchSchedule, label: st('research.scheduleWeekly'), testId: 'watch-schedule-weekly' },
      ] as const,
    [st],
  )
  if (!open || typeof document === 'undefined') return null
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (
      readOnly ||
      !name.trim() ||
      saving ||
      agentsQuery.isError ||
      !selectedAgentId ||
      !agentOptions.some((option) => option.value === selectedAgentId)
    )
      return
    setSaving(true)
    try {
      const urls = parseLines(urlsText)
      const keywords = parseKeywords(keywordsText)
      const saved = watch
        ? await updateResearchWatch(watch.id, {
            name: name.trim(),
            urls,
            keywords,
            prompt: prompt.trim(),
            schedule,
            agent_id: selectedAgentId,
            enabled,
          })
        : await createResearchWatch({
            target_kind: targetKind,
            target_id: targetId,
            name: name.trim(),
            urls,
            keywords,
            prompt: prompt.trim(),
            schedule,
            agent_id: selectedAgentId,
            enabled,
          })
      void qc.invalidateQueries({ queryKey: researchQueryKeys.watchesAll })
      pushToast({
        tone: 'success',
        title: watch ? st('research.updatedToast') : st('research.createdToast'),
      })
      onSaved?.(saved)
      onClose()
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    } finally {
      setSaving(false)
    }
  }
  const handleDelete = async () => {
    if (!watch || readOnly) return
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    setSaving(true)
    try {
      await deleteResearchWatch(watch.id)
      void qc.invalidateQueries({ queryKey: researchQueryKeys.watchesAll })
      void qc.invalidateQueries({ queryKey: researchQueryKeys.digestsAll })
      pushToast({ tone: 'success', title: st('research.deletedToast') })
      onDeleted?.(watch.id)
      onClose()
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    } finally {
      setSaving(false)
    }
  }

  return createPortal(
    <div
      data-testid="research-watch-modal-backdrop"
      className="weft-backdrop-enter fixed inset-0 z-[80] flex items-center justify-center bg-black/35 p-4 backdrop-blur-[6px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        data-testid="research-watch-modal"
        className="weft-glass-float weft-modal-enter w-full max-w-lg overflow-hidden rounded-[var(--radius-overlay,18px)] border border-[var(--line-strong)]"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--line)] px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] bg-[var(--signal-bg)] text-[var(--signal)]">
              <Radar className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold tracking-tight text-[var(--ink)]">
                {watch ? st('research.editWatch') : st('research.createWatch')}
              </h2>
              <p className="truncate text-[11px] text-[var(--ink-2)]">
                {st('research.panelSubtitle')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--ink-3)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <form
          data-testid="research-watch-form"
          onSubmit={(e) => void handleSubmit(e)}
          className="max-h-[78vh] space-y-3.5 overflow-y-auto p-5 text-xs"
        >
          {agentsQuery.isError && (
            <div
              data-testid="research-watch-agents-query-error"
              role="status"
              className="flex items-center gap-2 rounded-[10px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3 py-2 text-[11px] text-[var(--danger)]"
            >
              <span className="min-w-0 flex-1">{t('ai.dataUnavailable')}</span>
              <button
                type="button"
                className="cursor-pointer font-medium underline underline-offset-2"
                onClick={() => void agentsQuery.refetch()}
              >
                {t('ai.retryData')}
              </button>
            </div>
          )}
          <label className="block space-y-1.5">
            <span className="text-[11px] font-medium text-[var(--ink-2)]">
              {st('research.fieldName')}
            </span>
            <Input
              size="lg"
              autoFocus
              required
              disabled={readOnly}
              data-testid="research-watch-name-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={st('research.fieldNamePlaceholder')}
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-[11px] font-medium text-[var(--ink-2)]">
              {st('research.fieldUrls')}
            </span>
            <Textarea
              rows={3}
              mono
              disabled={readOnly}
              data-testid="research-watch-urls-input"
              value={urlsText}
              onChange={(e) => setUrlsText(e.target.value)}
              placeholder={st('research.fieldUrlsPlaceholder')}
              className="text-[11px]"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-[11px] font-medium text-[var(--ink-2)]">
              {st('research.fieldKeywords')}
            </span>
            <Input
              disabled={readOnly}
              data-testid="research-watch-keywords-input"
              value={keywordsText}
              onChange={(e) => setKeywordsText(e.target.value)}
              placeholder={st('research.fieldKeywordsPlaceholder')}
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-[11px] font-medium text-[var(--ink-2)]">
              {st('research.fieldPrompt')}
            </span>
            <Textarea
              rows={3}
              disabled={readOnly}
              data-testid="research-watch-prompt-input"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={st('research.fieldPromptPlaceholder')}
            />
          </label>

          <div className="@container">
            <div className="grid grid-cols-1 gap-3 @sm:grid-cols-2">
              <div className="space-y-1">
                <span className="block text-[11px] font-medium text-[var(--ink-2)]">
                  {st('research.fieldSchedule')}
                </span>
                <SegmentedPill<ResearchSchedule>
                  value={schedule}
                  onChange={setSchedule}
                  size="xs"
                  ariaLabel={st('research.fieldSchedule')}
                  options={scheduleOptions}
                  className="w-full justify-between"
                />
              </div>

              <div className="space-y-1">
                <span className="block text-[11px] font-medium text-[var(--ink-2)]">
                  {st('research.fieldAgent')}
                </span>
                <CustomSelect
                  value={selectedAgentId}
                  onChange={setAgentId}
                  options={agentOptions}
                  disabled={readOnly}
                  ariaLabel={st('research.fieldAgent')}
                  dataTestId="research-watch-agent-select"
                  className="w-full"
                />
              </div>
            </div>
          </div>

          <Switch
            layout="row"
            disabled={readOnly}
            checked={enabled}
            onCheckedChange={setEnabled}
            dataTestId="research-watch-enabled-toggle"
            label={st('research.fieldEnabled')}
          />

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3.5">
            <div>
              {watch && !readOnly && (
                <Button
                  size="sm"
                  variant="danger"
                  disabled={saving}
                  data-testid="research-watch-delete-btn"
                  onClick={() => void handleDelete()}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{confirmDelete ? t('common.confirmDelete') : t('common.delete')}</span>
                </Button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="ghost" onClick={onClose}>
                {t('common.cancel')}
              </Button>
              {!readOnly && (
                <Button
                  type="submit"
                  size="sm"
                  variant="primary"
                  disabled={
                    saving ||
                    !name.trim() ||
                    agentsQuery.isError ||
                    !selectedAgentId ||
                    !agentOptions.some((option) => option.value === selectedAgentId)
                  }
                  data-testid="research-watch-submit-btn"
                >
                  {saving ? t('common.saving') : watch ? t('common.save') : t('common.create')}
                </Button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  )
}
