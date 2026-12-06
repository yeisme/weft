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
import { maturityTone, rightsTone } from './badges'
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
  return role.templates.find((t) => t.locale === 'en')?.locale || role.templates[0]?.locale || 'en'
}

export function SolutionDrawer({
  solutionKey,
  onClose,
  onOpenDesigner,
}: SolutionDrawerProps) {
  const { t } = useI18n()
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

  const handleCopyRef = async (roleName?: string, locale?: string) => {
    if (!detail) return
    const ref = formatPromptRepoRef({
      repo: detail.key.repo,
      pkg: detail.key.package,
      id: detail.key.id,
      version: detail.version,
      role: roleName ?? primaryRole?.name ?? 'main',
      locale: locale ?? primaryLocale,
    })
    await host.copyText(ref)
    pushToast({ tone: 'success', title: 'Copied promptrepo:// reference', description: ref })
  }

  return (
    <Drawer
      open={Boolean(solutionKey)}
      onClose={onClose}
      title={
        detail?.locales?.en?.title ||
        detail?.locales?.['zh-CN']?.title ||
        solutionKey?.id ||
        'Solution Inspector'
      }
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
        <div className="py-8 text-center text-xs text-[var(--text-muted)]">
          Loading solution details…
        </div>
      ) : detailQuery.isError || !detail ? (
        <div className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] p-3 text-xs text-[var(--danger)]">
          Failed to inspect solution metadata.
        </div>
      ) : (
        <div className="space-y-5 text-xs">
          {/* Versioned Ref Box */}
          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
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

          {/* Summaries & Badges */}
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1.5">
              <Badge tone="neutral" className="font-mono">
                {detail.category}
              </Badge>
              <Badge tone={maturityTone(detail.maturity)}>{detail.maturity}</Badge>
              <Badge tone={rightsTone(detail.rights)}>{detail.rights}</Badge>
              {detail.tags?.map((tag) => (
                <Badge key={tag} tone="neutral" className="font-mono">
                  {tag}
                </Badge>
              ))}
            </div>
            {detail.locales?.en?.summary && (
              <p className="leading-relaxed text-[var(--text-secondary)]">
                {detail.locales.en.summary}
              </p>
            )}
            {detail.locales?.['zh-CN']?.summary && (
              <p className="leading-relaxed text-[var(--text-muted)]">
                {detail.locales['zh-CN'].summary}
              </p>
            )}
          </div>

          {/* Linked Vault Assets */}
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
              primaryRole?.templates.find((t) => t.locale === primaryLocale)?.template_digest ||
              primaryRole?.contract?.template_digest
            }
            readOnly={writeDisabled}
          />

          {/* Roles Matrix */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                <Layers className="h-3.5 w-3.5" />
                {t('library.rolesMatrix', { count: detail.roles.length })}
              </h3>
            </div>
            <div className="space-y-2">
              {detail.roles.map((role) => {
                const loc = preferredLocale(role)
                const undeclared = role.consistency.undeclared?.length ?? 0
                const unused = role.consistency.unused?.length ?? 0
                const inputCount = role.contract?.inputs.length ?? 0
                return (
                  <div
                    key={role.name}
                    className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-[var(--text-primary)]">
                          {role.name}
                        </span>
                        <Badge tone="neutral">
                          {role.templates.map((t) => t.locale).join(', ')}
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
                          Edit
                        </Button>
                      </div>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <Badge tone="neutral">{inputCount} inputs</Badge>
                      <Badge tone="neutral">{role.fixtures.total} fixtures</Badge>
                      {role.contract && (
                        <Badge tone={role.contract.digest_fresh ? 'emerald' : 'amber'}>
                          {role.contract.digest_fresh ? (
                            <CheckCircle2 className="h-3 w-3" />
                          ) : (
                            <AlertTriangle className="h-3 w-3" />
                          )}
                          {role.contract.digest_fresh ? 'Digest fresh' : 'Digest stale'}
                        </Badge>
                      )}
                      <Badge tone={mirrorBadgeTone(role.mirror.state)}>
                        Mirror: {role.mirror.state}
                      </Badge>
                      {undeclared > 0 && <Badge tone="amber">{undeclared} undeclared</Badge>}
                      {unused > 0 && <Badge tone="neutral">{unused} unused</Badge>}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Primary Role Inputs Summary */}
          {primaryRole?.contract && primaryRole.contract.inputs.length > 0 && (
            <div>
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Contract Inputs ({primaryRole.name} · {primaryRole.contract.locale})
              </h3>
              <div className="divide-y divide-[var(--border-hairline)] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
                {primaryRole.contract.inputs.map((inp) => (
                  <div key={inp.name} className="flex items-center justify-between px-3 py-2">
                    <div className="min-w-0">
                      <span className="font-mono text-[11px] font-medium text-[var(--text-primary)]">
                        {inp.name}
                      </span>
                      {inp.labels?.en && (
                        <span className="ml-2 text-[11px] text-[var(--text-muted)]">
                          {inp.labels.en}
                        </span>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Badge tone="neutral" className="font-mono">
                        {inp.type}
                      </Badge>
                      {inp.required && <Badge tone="amber">req</Badge>}
                      {(inp.sensitive || inp.sensitivity === 'sensitive') && (
                        <Badge tone="danger">sensitive</Badge>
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
