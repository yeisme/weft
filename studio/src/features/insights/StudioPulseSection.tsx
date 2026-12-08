import { useNavigate } from 'react-router-dom'
import { ArrowUpRight, LayoutGrid, Radar, ShieldCheck, Zap } from 'lucide-react'
import type { StudioPulseDTO } from '../../api/endpoints/insights'
import { useI18n } from '../../i18n'

export interface StudioPulseSectionProps {
  pulse: StudioPulseDTO
}

export function StudioPulseSection({ pulse }: StudioPulseSectionProps) {
  const { t } = useI18n()
  const navigate = useNavigate()

  return (
    <section data-testid="studio-pulse-section" className="space-y-3">
      <h2 className="text-xs font-semibold tracking-tight text-[var(--ink-2)]">
        {t('pulse.sectionTitle')}
      </h2>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {/* 1. Spatial Canvas & Tasks */}
        <button
          type="button"
          data-testid="pulse-card-canvas"
          onClick={() => navigate('/tasks')}
          className="weft-card group flex flex-col justify-between rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] px-4 py-3.5 text-left transition-colors hover:border-[var(--line-strong)] cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--ink-2)]">
              <LayoutGrid className="h-3.5 w-3.5 text-[var(--ink-3)]" />
              <span>{t('pulse.canvasTasksTitle')}</span>
            </span>
            <ArrowUpRight className="h-3.5 w-3.5 text-[var(--ink-3)] transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[var(--ink)]" />
          </div>

          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-xl font-semibold tracking-tight tabular-nums text-[var(--ink)]">
              {pulse.tasks_done} / {pulse.tasks_total}
            </span>
            {pulse.tasks_in_progress > 0 && (
              <span className="rounded-full border border-[var(--signal-border)] bg-[var(--signal-bg)] px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-[var(--signal)]">
                {t('pulse.tasksInProgress', { count: pulse.tasks_in_progress })}
              </span>
            )}
          </div>

          <div className="mt-1.5 truncate text-[11px] tabular-nums text-[var(--ink-3)]">
            {t('pulse.canvasTasksMeta', {
              nodes: pulse.canvas_nodes,
              edges: pulse.canvas_edges,
            })}
          </div>
        </button>

        {/* 2. Scheduled Research Radar */}
        <button
          type="button"
          data-testid="pulse-card-research"
          onClick={() => navigate('/topics')}
          className="weft-card group flex flex-col justify-between rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] px-4 py-3.5 text-left transition-colors hover:border-[var(--line-strong)] cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--ink-2)]">
              <Radar className="h-3.5 w-3.5 text-[var(--ink-3)]" />
              <span>{t('pulse.researchTitle')}</span>
            </span>
            <ArrowUpRight className="h-3.5 w-3.5 text-[var(--ink-3)] transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[var(--ink)]" />
          </div>

          <div className="mt-2 flex items-center gap-2">
            <span className="font-mono text-xl font-semibold tracking-tight tabular-nums text-[var(--ink)]">
              {pulse.research_watches_active}
            </span>
            {pulse.research_unread > 0 && (
              <span
                data-testid="pulse-research-unread-badge"
                className="inline-flex items-center gap-1 rounded-full bg-[var(--danger-bg)] px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[var(--danger)]"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--danger)]" />
                <span>{t('pulse.researchUnread', { count: pulse.research_unread })}</span>
              </span>
            )}
          </div>

          <div className="mt-1.5 truncate text-[11px] tabular-nums text-[var(--ink-3)]">
            {t('pulse.researchMeta', { digests: pulse.research_digests_total })}
          </div>
        </button>

        {/* 3. Remote ACP Security Shield */}
        <button
          type="button"
          data-testid="pulse-card-remote-acp"
          onClick={() => navigate('/ai')}
          className="weft-card group flex flex-col justify-between rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] px-4 py-3.5 text-left transition-colors hover:border-[var(--line-strong)] cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--ink-2)]">
              <ShieldCheck className="h-3.5 w-3.5 text-[var(--ink-3)]" />
              <span>{t('pulse.remoteAcpTitle')}</span>
            </span>
            <ArrowUpRight className="h-3.5 w-3.5 text-[var(--ink-3)] transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[var(--ink)]" />
          </div>

          <div className="mt-2 font-mono text-xl font-semibold tracking-tight tabular-nums text-[var(--ink)]">
            {pulse.remote_acp_online} / {pulse.remote_acp_nodes}
          </div>

          <div className="mt-1.5 truncate text-[11px] tabular-nums text-[var(--ink-3)]">
            {t('pulse.remoteAcpMeta', { count: pulse.remote_acp_redactions })}
          </div>
        </button>

        {/* 4. Dynamic Engine 7d Executions */}
        <button
          type="button"
          data-testid="pulse-card-automation"
          onClick={() => navigate('/ai')}
          className="weft-card group flex flex-col justify-between rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] px-4 py-3.5 text-left transition-colors hover:border-[var(--line-strong)] cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--ink-2)]">
              <Zap className="h-3.5 w-3.5 text-[var(--ink-3)]" />
              <span>{t('pulse.automationTitle')}</span>
            </span>
            <ArrowUpRight className="h-3.5 w-3.5 text-[var(--ink-3)] transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[var(--ink)]" />
          </div>

          <div className="mt-2 font-mono text-xl font-semibold tracking-tight tabular-nums text-[var(--ink)]">
            {pulse.automation_runs_7d.toLocaleString()}
          </div>

          <div className="mt-1.5 truncate text-[11px] text-[var(--ink-3)]">
            {t('pulse.automationMeta')}
          </div>
        </button>
      </div>
    </section>
  )
}
