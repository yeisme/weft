import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useOutletContext, useSearchParams } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import { getOverviewAnalytics } from '../../api/endpoints/analytics'
import { seedDemoDramaProject } from '../../api/endpoints/drama'
import type { RepoDTO } from '../../api/types.gen'
import { buildDramaUrl, buildTemplatesUrl, buildVaultUrl } from '../../app/router'
import {
  CreativeIconBadge,
  type AccentPalette,
  type CreativeIconName,
} from '../../components/icons/CreativeIcon'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { MultiModelExportModal } from '../drama/MultiModelExportModal'
import {
  DramaStageCoverageCard,
  EvidenceTrendCard,
  TemplateEcosystemCard,
} from './OverviewCharts'
import { OverviewHeroCard } from './OverviewHeroCard'
import { VaultSpectrumCard } from './VaultSpectrumCard'

interface ShellContext {
  activeRepoId?: string
  repos: RepoDTO[]
}

export function OverviewPage() {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
  const { activeRepoId } = useOutletContext<ShellContext>()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const qc = useQueryClient()

  const pushToast = useUIStore((s) => s.pushToast)
  const triggerStudioAction = useUIStore((s) => s.triggerStudioAction)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const authLocked = useUIStore((s) => s.authLocked)
  const writeDisabled = daemonReadonly || authLocked

  const repoId = searchParams.get('repo') || activeRepoId || undefined
  const [seedingDemo, setSeedingDemo] = useState(false)
  const [exportProjectId, setExportProjectId] = useState<string | null>(null)

  const analyticsQuery = useQuery({
    queryKey: queryKeys.overviewAnalytics(repoId),
    queryFn: ({ signal }) => getOverviewAnalytics(repoId, signal),
  })

  const data = analyticsQuery.data
  const summary = data?.summary ?? {
    drama_project_count: 0,
    drama_completion_pct: 0,
    local_template_count: 0,
    remote_source_count: 0,
    remote_pack_count: 0,
    vault_asset_count: 0,
    vault_approved_pct: 0,
    evidence_count: 0,
  }

  const handleSeedDemo = async () => {
    if (writeDisabled || seedingDemo) return
    setSeedingDemo(true)
    try {
      const res = await seedDemoDramaProject()
      void qc.invalidateQueries({ queryKey: queryKeys.dramaProjects })
      void qc.invalidateQueries({ queryKey: queryKeys.overviewAnalytics(repoId) })
      pushToast({
        tone: 'success',
        title: t('drama.seededDemoToast'),
        description: res.project.title,
      })
      navigate(buildDramaUrl({ project: res.project.id }))
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setSeedingDemo(false)
    }
  }

  const kpis: Array<{
    id: string
    icon: CreativeIconName
    accent: AccentPalette
    label: string
    value: string
    sub: string
    onClick: () => void
  }> = [
    {
      id: 'drama',
      icon: 'clapperboard',
      accent: 'amber',
      label: t('overview.kpiDrama'),
      value: String(summary.drama_project_count),
      sub: isZh
        ? `平均完成率 ${Math.round(summary.drama_completion_pct)}%`
        : `${Math.round(summary.drama_completion_pct)}% avg ready`,
      onClick: () => navigate(buildDramaUrl()),
    },
    {
      id: 'templates',
      icon: 'compass',
      accent: 'sky',
      label: t('overview.kpiTemplates'),
      value: String(summary.local_template_count + summary.remote_pack_count),
      sub: isZh
        ? `${summary.local_template_count} 本地 · ${summary.remote_pack_count} 远程包`
        : `${summary.local_template_count} local · ${summary.remote_pack_count} remote`,
      onClick: () => navigate(buildTemplatesUrl({ repo: repoId })),
    },
    {
      id: 'vault',
      icon: 'image',
      accent: 'emerald',
      label: t('overview.kpiVault'),
      value: String(summary.vault_asset_count),
      sub: isZh
        ? `质检通过率 ${Math.round(summary.vault_approved_pct)}%`
        : `${Math.round(summary.vault_approved_pct)}% QA approved`,
      onClick: () => navigate(buildVaultUrl()),
    },
    {
      id: 'evidence',
      icon: 'sparkles',
      accent: 'violet',
      label: t('overview.kpiEvidence'),
      value: String(summary.evidence_count),
      sub: isZh
        ? `${summary.remote_source_count} 个已接入远程源`
        : `${summary.remote_source_count} remote source(s)`,
      onClick: () => navigate(buildTemplatesUrl({ repo: repoId, tab: 'remotes' })),
    },
  ]

  const quickLaunches: Array<{
    id: string
    icon: CreativeIconName
    accent: AccentPalette
    title: string
    desc: string
    onClick: () => void
  }> = [
    {
      id: 'new-drama',
      icon: 'film',
      accent: 'amber',
      title: t('overview.launchNewDrama'),
      desc: t('overview.launchNewDramaDesc'),
      onClick: () => {
        navigate(buildDramaUrl())
        setTimeout(() => triggerStudioAction('drama-create'), 40)
      },
    },
    {
      id: 'remote-market',
      icon: 'crown',
      accent: 'violet',
      title: t('overview.launchRemoteMarket'),
      desc: t('overview.launchRemoteMarketDesc'),
      onClick: () => navigate(buildTemplatesUrl({ repo: repoId, tab: 'remotes' })),
    },
    {
      id: 'import-pack',
      icon: 'package',
      accent: 'teal',
      title: t('overview.launchImportPack'),
      desc: t('overview.launchImportPackDesc'),
      onClick: () => navigate(buildTemplatesUrl({ repo: repoId, tab: 'packs' })),
    },
    {
      id: 'open-vault',
      icon: 'palette',
      accent: 'emerald',
      title: t('overview.launchVault'),
      desc: t('overview.launchVaultDesc'),
      onClick: () => navigate(buildVaultUrl()),
    },
  ]

  return (
    <div data-testid="overview-page" className="h-full overflow-y-auto bg-[var(--bg-canvas)]">
      <div className="mx-auto max-w-[1380px] space-y-6 px-6 py-6 pb-16">
        <OverviewHeroCard
          activeProject={data?.active_project}
          completionPct={summary.drama_completion_pct}
          dramaStages={data?.drama_stages ?? []}
          seedingDemo={seedingDemo}
          writeDisabled={writeDisabled}
          onContinueDrama={(id) => navigate(buildDramaUrl({ project: id }))}
          onOpenExport={(id) => setExportProjectId(id)}
          onSeedDemo={() => void handleSeedDemo()}
          onCreateProject={() => {
            navigate(buildDramaUrl())
            setTimeout(() => triggerStudioAction('drama-create'), 40)
          }}
        />

        {/* 4 Crisp KPI Metric Pills */}
        <section
          aria-label={t('overview.kpiAria')}
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
        >
          {kpis.map((kpi) => (
            <button
              key={kpi.id}
              type="button"
              data-testid={`overview-kpi-${kpi.id}`}
              onClick={kpi.onClick}
              className="group weft-card flex items-center gap-4 rounded-2xl p-4 text-left transition-all duration-150 hover:-translate-y-0.5 hover:bg-[var(--bg-elevated)]/80 cursor-pointer"
            >
              <CreativeIconBadge icon={kpi.icon} accent={kpi.accent} size="md" />
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-medium text-[var(--text-secondary)]">
                  {kpi.label}
                </div>
                <div className="mt-0.5 text-2xl font-semibold tracking-tight tabular-nums text-[var(--text-primary)]">
                  {kpi.value}
                </div>
                <div className="truncate text-[11px] text-[var(--text-muted)]">{kpi.sub}</div>
              </div>
              <ArrowUpRight className="h-4 w-4 shrink-0 text-[var(--text-muted)] opacity-0 transition-opacity group-hover:opacity-100" />
            </button>
          ))}
        </section>

        {/* 2x2 Visual Analytics Bento Grid */}
        <section className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <DramaStageCoverageCard stages={data?.drama_stages ?? []} />
          <TemplateEcosystemCard
            categories={data?.template_categories ?? []}
            sources={
              data?.template_sources ?? { local: 0, remote_subscribed: 0, remote_available: 0 }
            }
          />
          <VaultSpectrumCard
            spectrum={data?.vault_spectrum ?? []}
            qa={data?.vault_qa ?? { approved: 0, pending: 0, rejected: 0 }}
            aspects={
              data?.vault_aspects ?? { square: 0, landscape: 0, wide: 0, portrait: 0 }
            }
          />
          <EvidenceTrendCard trend={data?.evidence_trend ?? []} />
        </section>

        {/* Quick Launch Row */}
        <section className="space-y-3">
          <div className="text-xs font-medium text-[var(--text-secondary)]">
            {t('overview.quickLaunch')}
          </div>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {quickLaunches.map((item) => (
              <button
                key={item.id}
                type="button"
                data-testid={`overview-launch-${item.id}`}
                onClick={item.onClick}
                className="group weft-card flex items-start gap-3 rounded-2xl p-4 text-left transition-all duration-150 hover:-translate-y-0.5 hover:bg-[var(--bg-elevated)]/80 cursor-pointer"
              >
                <CreativeIconBadge icon={item.icon} accent={item.accent} size="sm" />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center justify-between gap-1 text-xs font-semibold text-[var(--text-primary)]">
                    <span className="truncate">{item.title}</span>
                    <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </div>
                  <p className="line-clamp-2 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                    {item.desc}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>
      </div>

      {exportProjectId && (
        <MultiModelExportModal
          open
          projectId={exportProjectId}
          projectTitle={data?.active_project?.title}
          onClose={() => setExportProjectId(null)}
        />
      )}
    </div>
  )
}
