import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Copy, ExternalLink, Layers, Terminal } from 'lucide-react'
import { listTemplateDemos } from '../../api/endpoints/demos'
import { formatPromptRepoRef, getSolution, readFile } from '../../api/endpoints/solutions'
import type { RoleDTO, SolutionDetailDTO, SolutionKeyDTO, TemplateDemoDTO } from '../../api/types.gen'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { Badge, type BadgeTone } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { FloatingRightRail, type FloatingRailTab } from '../../components/ui/FloatingRightRail'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { TemplateTranslatePanel } from '../templates/TemplateTranslatePanel'
import { getCategoryLabel } from './GalleryGrid'
import { LinkedAssetsStrip } from './LinkedAssetsStrip'
import { SolutionDrawerDemosTab } from './SolutionDrawerDemosTab'

export type SolutionDrawerTab = 'demos' | 'prompt' | 'translate' | 'assets'

interface SolutionDrawerProps {
  solutionKey: SolutionKeyDTO | null
  initialTab?: SolutionDrawerTab
  onClose: () => void
  onOpenDesigner: (key: SolutionKeyDTO, role?: string, locale?: string) => void
  onRemixDemo?: (detail: SolutionDetailDTO, demo: TemplateDemoDTO) => void
  onAddDemo?: (key: SolutionKeyDTO, role?: string) => void
  onRequestFork?: (detail: SolutionDetailDTO) => void
}

function mirrorBadgeTone(state: string): BadgeTone {
  switch (state) {
    case 'fresh':
      return 'emerald'
    case 'stale':
    case 'legacy_registered_zh':
      return 'amber'
    default:
      return 'neutral'
  }
}

function preferredLocale(role: RoleDTO): string {
  return role.templates.find((tpl) => tpl.locale === 'en')?.locale || role.templates[0]?.locale || 'en'
}

export function SolutionDrawer({
  solutionKey,
  initialTab = 'demos',
  onClose,
  onOpenDesigner,
  onRemixDemo,
  onAddDemo,
  onRequestFork,
}: SolutionDrawerProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
  const pushToast = useUIStore((s) => s.pushToast)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const authLocked = useUIStore((s) => s.authLocked)
  const writeDisabled = daemonReadonly || authLocked

  const [tabState, setTabState] = useState<{ key: string; tab: SolutionDrawerTab }>({
    key: '',
    tab: initialTab,
  })
  const [highlightedVar, setHighlightedVar] = useState<string | null>(null)

  const currentSolId = solutionKey ? `${solutionKey.repo}/${solutionKey.package}/${solutionKey.id}` : ''
  const activeTab: SolutionDrawerTab =
    tabState.key === `${currentSolId}:${initialTab}` ? tabState.tab : initialTab
  const setActiveTab = (tab: SolutionDrawerTab) =>
    setTabState({ key: `${currentSolId}:${initialTab}`, tab })

  const detailQuery = useQuery({
    queryKey: solutionKey
      ? queryKeys.solution(solutionKey.repo, solutionKey.package, solutionKey.id)
      : ['solution', 'none'],
    queryFn: ({ signal }) =>
      getSolution(solutionKey!.repo, solutionKey!.package, solutionKey!.id, signal),
    enabled: Boolean(solutionKey),
  })

  const demosQuery = useQuery({
    queryKey: solutionKey
      ? queryKeys.templateDemos({
          repo_id: solutionKey.repo,
          package: solutionKey.package,
          solution_id: solutionKey.id,
        })
      : ['templateDemos', 'none'],
    queryFn: ({ signal }) =>
      listTemplateDemos(
        {
          repo_id: solutionKey!.repo,
          package: solutionKey!.package,
          solution_id: solutionKey!.id,
        },
        signal,
      ),
    enabled: Boolean(solutionKey),
  })

  const detail = detailQuery.data
  const demos = demosQuery.data?.items ?? []
  const primaryRole = detail?.roles[0]
  const primaryLocale = primaryRole ? preferredLocale(primaryRole) : 'en'
  const primaryTemplate = primaryRole?.templates.find((tpl) => tpl.locale === primaryLocale) ?? primaryRole?.templates[0]

  const promptFileQuery = useQuery({
    queryKey:
      solutionKey && primaryTemplate?.rel_path
        ? queryKeys.file(solutionKey.repo, solutionKey.package, solutionKey.id, primaryTemplate.rel_path)
        : ['file', 'none'],
    queryFn: ({ signal }) =>
      readFile(solutionKey!.repo, solutionKey!.package, solutionKey!.id, primaryTemplate!.rel_path, signal),
    enabled: Boolean(solutionKey && primaryTemplate?.rel_path && activeTab === 'prompt'),
  })

  const canonicalRef = detail
    ? formatPromptRepoRef({
        repo: detail.key.repo,
        pkg: detail.key.package,
        id: detail.key.id,
        version: detail.version,
        role: primaryRole?.name ?? 'main',
        locale: primaryLocale,
      })
    : ''

  const mcpSnippet = detail
    ? JSON.stringify(
        {
          tool: 'weft_template_render',
          arguments: {
            repo_id: detail.key.repo,
            package: detail.key.package,
            solution_id: detail.key.id,
            role: primaryRole?.name ?? 'main',
            locale: primaryLocale,
            variables: {},
          },
        },
        null,
        2,
      )
    : ''

  const handleCopyText = async (text: string, desc?: string) => {
    await host.copyText(text)
    pushToast({ tone: 'success', title: t('designer.copied'), description: desc })
  }

  const title = isZh
    ? detail?.locales?.['zh-CN']?.title || detail?.locales?.en?.title || solutionKey?.id || ''
    : detail?.locales?.en?.title || detail?.locales?.['zh-CN']?.title || solutionKey?.id || ''

  const tabs: FloatingRailTab[] = [
    { id: 'demos', label: t('drawer.tabDemos'), badge: demos.length || undefined },
    { id: 'prompt', label: t('drawer.tabPrompt') },
    { id: 'translate', label: t('drawer.tabTranslate') },
    { id: 'assets', label: t('drawer.tabAssetsMcp') },
  ]

  return (
    <FloatingRightRail
      open={Boolean(solutionKey)}
      onClose={onClose}
      testId="solution-drawer-rail"
      initialWidth={480}
      minWidth={380}
      maxWidth={560}
      title={title}
      subtitle={
        solutionKey ? (
          <span className="font-mono text-[11px]">
            {solutionKey.package}/{solutionKey.id}
            {detail ? ` · v${detail.version}` : ''}
          </span>
        ) : undefined
      }
      headerActions={
        detail && (
          <Button
            variant="primary"
            size="xs"
            onClick={() =>
              onOpenDesigner(detail.key, primaryRole?.name ?? 'main', primaryLocale)
            }
          >
            <ExternalLink className="h-3 w-3" />
            {t('library.openInDesigner')}
          </Button>
        )
      }
      tabs={tabs}
      activeTab={activeTab}
      onSelectTab={(id) => setActiveTab(id as SolutionDrawerTab)}
    >
      {detailQuery.isLoading ? (
        <div className="py-10 text-center text-xs text-[var(--text-muted)]">
          {t('designer.loading')}
        </div>
      ) : detailQuery.isError || !detail ? (
        <div className="rounded-2xl bg-[var(--danger-bg)] p-4 text-xs text-[var(--danger)]">
          {isZh ? '无法读取配方元数据。' : 'Failed to inspect recipe metadata.'}
        </div>
      ) : activeTab === 'demos' ? (
        <SolutionDrawerDemosTab
          demos={demos}
          writeDisabled={writeDisabled}
          onAddDemo={onAddDemo ? () => onAddDemo(detail.key, primaryRole?.name ?? 'main') : undefined}
          onRemixDemo={onRemixDemo ? (demo) => onRemixDemo(detail, demo) : undefined}
        />
      ) : activeTab === 'prompt' ? (
        <div className="space-y-4 text-xs">
          <div className="flex flex-wrap gap-1.5">
            <Badge tone="neutral">{getCategoryLabel(detail.category, t)}</Badge>
            <Badge tone="neutral">{detail.maturity}</Badge>
            <Badge tone="neutral">{detail.rights}</Badge>
            {detail.tags?.slice(0, 5).map((tag) => (
              <Badge key={tag} tone="neutral" className="font-mono">
                {tag}
              </Badge>
            ))}
          </div>

          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
            <WeftMarkdown
              content={promptFileQuery.data?.content || ''}
              emptyText={promptFileQuery.isLoading ? t('designer.loading') : t('compose.emptyPromptHint')}
              compact
              showToolbar
              maxHeightClass="max-h-72"
              onVariableClick={(v) => setHighlightedVar(v)}
            />
          </div>

          <div className="space-y-2">
            <h3 className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
              <Layers className="h-3.5 w-3.5" />
              {t('library.rolesMatrix', { count: detail.roles.length })}
            </h3>
            {detail.roles.map((role) => {
              const loc = preferredLocale(role)
              return (
                <div key={role.name} className="rounded-2xl bg-[var(--bg-well)] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-[var(--text-primary)]">
                      {role.name}
                    </span>
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={() => onOpenDesigner(detail.key, role.name, loc)}
                    >
                      {t('library.open')}
                    </Button>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {role.contract && (
                      <Badge tone={role.contract.digest_fresh ? 'emerald' : 'amber'}>
                        {role.contract.digest_fresh ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : (
                          <AlertTriangle className="h-3 w-3" />
                        )}
                        {role.contract.digest_fresh
                          ? t('contract.digestFresh')
                          : t('contract.digestStale')}
                      </Badge>
                    )}
                    <Badge tone={mirrorBadgeTone(role.mirror.state)}>
                      {isZh ? '镜像' : 'Mirror'}: {role.mirror.state}
                    </Badge>
                  </div>
                </div>
              )
            })}
          </div>

          {primaryRole?.contract && primaryRole.contract.inputs.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-[11px] font-medium text-[var(--text-secondary)]">
                {t('library.contractInputs')} ({primaryRole.name})
              </h3>
              <div className="divide-y divide-[var(--border-hairline)] rounded-2xl bg-[var(--bg-well)]">
                {primaryRole.contract.inputs.map((inp) => (
                  <div
                    key={inp.name}
                    className={`flex items-center justify-between px-3.5 py-2.5 transition-colors ${
                      highlightedVar === inp.name ? 'bg-[var(--amber-bg)]' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <span className="font-mono text-[11px] font-medium text-[var(--text-primary)]">
                        {inp.name}
                      </span>
                      {(inp.labels?.['zh-CN'] || inp.labels?.en) && (
                        <span className="ml-2 text-[11px] text-[var(--text-muted)]">
                          {isZh
                            ? inp.labels?.['zh-CN'] || inp.labels?.en
                            : inp.labels?.en || inp.labels?.['zh-CN']}
                        </span>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Badge tone="neutral" className="font-mono">
                        {inp.type}
                      </Badge>
                      {inp.required && <Badge tone="amber">{isZh ? '必填' : 'req'}</Badge>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : activeTab === 'translate' ? (
        <TemplateTranslatePanel
          detail={detail}
          roleName={primaryRole?.name ?? 'main'}
          sourceLocale={primaryLocale}
          writeDisabled={writeDisabled}
          onRequestFork={onRequestFork ? () => onRequestFork(detail) : undefined}
        />
      ) : (
        <div className="space-y-4 text-xs">
          <div className="rounded-2xl bg-[var(--bg-well)] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-[var(--text-muted)]">
                {t('library.versionedRef')}
              </span>
              <Button variant="ghost" size="xs" onClick={() => void handleCopyText(canonicalRef, canonicalRef)}>
                <Copy className="h-3 w-3" />
                {t('library.copyRef')}
              </Button>
            </div>
            <div className="mt-1 break-all font-mono text-[11px] text-[var(--text-primary)]">
              {canonicalRef}
            </div>
          </div>

          <LinkedAssetsStrip
            repoId={detail.key.repo}
            solutionRef={formatPromptRepoRef({
              repo: detail.key.repo,
              pkg: detail.key.package,
              id: detail.key.id,
              version: detail.version,
            })}
            role={primaryRole?.name ?? 'main'}
            locale={primaryLocale}
            currentTemplateDigest={
              primaryTemplate?.template_digest || primaryRole?.contract?.template_digest
            }
            readOnly={writeDisabled}
          />

          <div className="space-y-2 rounded-2xl bg-[var(--bg-well)] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                <Terminal className="h-3.5 w-3.5 text-[var(--pal-sky)]" />
                {t('translate.mcpSnippetTitle')}
              </span>
              <Button variant="ghost" size="xs" onClick={() => void handleCopyText(mcpSnippet)}>
                <Copy className="h-3 w-3" />
                {t('markdown.copyCode')}
              </Button>
            </div>
            <pre className="overflow-x-auto rounded-xl bg-[var(--bg-canvas)] p-3 font-mono text-[10.5px] leading-relaxed text-[var(--text-secondary)]">
              {mcpSnippet}
            </pre>
          </div>
        </div>
      )}
    </FloatingRightRail>
  )
}
