import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Copy, ExternalLink, Layers } from 'lucide-react'
import { formatPromptRepoRef, getSolution } from '../../api/endpoints/solutions'
import type { RoleDTO, SolutionKeyDTO } from '../../api/types.gen'
import { Badge, type BadgeTone } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Drawer } from '../../components/ui/Drawer'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { getCategoryLabel } from './GalleryGrid'
import { LinkedAssetsStrip } from './LinkedAssetsStrip'

interface SolutionDrawerProps {
  solutionKey: SolutionKeyDTO | null
  onClose: () => void
  onOpenDesigner: (key: SolutionKeyDTO, role?: string, locale?: string) => void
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
  onClose,
  onOpenDesigner,
}: SolutionDrawerProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
  const pushToast = useUIStore((s) => s.pushToast)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const authLocked = useUIStore((s) => s.authLocked)
  const writeDisabled = daemonReadonly || authLocked

  const detailQuery = useQuery({
    queryKey: solutionKey
      ? queryKeys.solution(solutionKey.repo, solutionKey.package, solutionKey.id)
      : ['solution', 'none'],
    queryFn: ({ signal }) =>
      getSolution(solutionKey!.repo, solutionKey!.package, solutionKey!.id, signal),
    enabled: Boolean(solutionKey),
  })

  const detail = detailQuery.data
  const primaryRole = detail?.roles[0]
  const primaryLocale = primaryRole ? preferredLocale(primaryRole) : 'en'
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

  const handleCopyRef = async (roleName?: string, loc?: string) => {
    if (!detail) return
    const ref = formatPromptRepoRef({
      repo: detail.key.repo,
      pkg: detail.key.package,
      id: detail.key.id,
      version: detail.version,
      role: roleName ?? primaryRole?.name ?? 'main',
      locale: loc ?? primaryLocale,
    })
    await host.copyText(ref)
    pushToast({ tone: 'success', title: t('designer.copied'), description: ref })
  }

  const title = isZh
    ? detail?.locales?.['zh-CN']?.title || detail?.locales?.en?.title || solutionKey?.id || ''
    : detail?.locales?.en?.title || detail?.locales?.['zh-CN']?.title || solutionKey?.id || ''

  return (
    <Drawer
      open={Boolean(solutionKey)}
      onClose={onClose}
      widthClass="max-w-lg"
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
            size="sm"
            onClick={() =>
              onOpenDesigner(detail.key, primaryRole?.name ?? 'main', primaryLocale)
            }
          >
            <ExternalLink className="h-3.5 w-3.5" />
            {t('library.openInDesigner')}
          </Button>
        )
      }
    >
      {detailQuery.isLoading ? (
        <div className="py-10 text-center text-xs text-[var(--text-muted)]">
          {t('designer.loading')}
        </div>
      ) : detailQuery.isError || !detail ? (
        <div className="rounded-2xl bg-[var(--danger-bg)] p-4 text-xs text-[var(--danger)]">
          {isZh ? '无法读取配方元数据。' : 'Failed to inspect recipe metadata.'}
        </div>
      ) : (
        <div className="space-y-5 text-xs">
          <div className="rounded-2xl bg-[var(--bg-well)] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-[var(--text-muted)]">
                {t('library.versionedRef')}
              </span>
              <Button variant="ghost" size="xs" onClick={() => void handleCopyRef()}>
                <Copy className="h-3 w-3" />
                {t('library.copyRef')}
              </Button>
            </div>
            <div className="mt-1 break-all font-mono text-[11px] text-[var(--text-primary)]">
              {canonicalRef}
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex flex-wrap gap-1.5">
              <Badge tone="neutral">{getCategoryLabel(detail.category, t)}</Badge>
              <Badge tone="neutral">{detail.maturity}</Badge>
              <Badge tone="neutral">{detail.rights}</Badge>
              {detail.tags?.slice(0, 6).map((tag) => (
                <Badge key={tag} tone="neutral" className="font-mono">
                  {tag}
                </Badge>
              ))}
            </div>
            {(detail.locales?.['zh-CN']?.summary || detail.locales?.en?.summary) && (
              <p className="leading-relaxed text-[var(--text-secondary)]">
                {isZh
                  ? detail.locales?.['zh-CN']?.summary || detail.locales?.en?.summary
                  : detail.locales?.en?.summary || detail.locales?.['zh-CN']?.summary}
              </p>
            )}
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
              primaryRole?.templates.find((tpl) => tpl.locale === primaryLocale)
                ?.template_digest || primaryRole?.contract?.template_digest
            }
            readOnly={writeDisabled}
          />

          <div className="space-y-2.5">
            <h3 className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
              <Layers className="h-3.5 w-3.5" />
              {t('library.rolesMatrix', { count: detail.roles.length })}
            </h3>
            <div className="space-y-2">
              {detail.roles.map((role) => {
                const loc = preferredLocale(role)
                const inputCount = role.contract?.inputs.length ?? 0
                return (
                  <div key={role.name} className="rounded-2xl bg-[var(--bg-well)] p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-[var(--text-primary)]">
                          {role.name}
                        </span>
                        <Badge tone="neutral">
                          {role.templates.map((tpl) => tpl.locale).join(', ')}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => void handleCopyRef(role.name, loc)}
                        >
                          <Copy className="h-3 w-3" />
                        </Button>
                        <Button
                          variant="secondary"
                          size="xs"
                          onClick={() => onOpenDesigner(detail.key, role.name, loc)}
                        >
                          {t('library.open')}
                        </Button>
                      </div>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <Badge tone="neutral">
                        {isZh ? `${inputCount} 参数` : `${inputCount} inputs`}
                      </Badge>
                      <Badge tone="neutral">
                        {isZh ? `${role.fixtures.total} 用例` : `${role.fixtures.total} fixtures`}
                      </Badge>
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
          </div>

          {primaryRole?.contract && primaryRole.contract.inputs.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-[11px] font-medium text-[var(--text-secondary)]">
                {t('library.contractInputs')} ({primaryRole.name})
              </h3>
              <div className="divide-y divide-[var(--border-hairline)] rounded-2xl bg-[var(--bg-well)]">
                {primaryRole.contract.inputs.map((inp) => (
                  <div key={inp.name} className="flex items-center justify-between px-3.5 py-2.5">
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
                      {inp.required && (
                        <Badge tone="amber">{isZh ? '必填' : 'req'}</Badge>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </Drawer>
  )
}
