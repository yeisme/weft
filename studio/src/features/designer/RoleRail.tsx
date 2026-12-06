import { AlertTriangle, CheckCircle2, Layers, Lock } from 'lucide-react'
import type { RoleDTO, SolutionKeyDTO } from '../../api/types.gen'
import { Badge } from '../../components/ui/Badge'
import { useI18n } from '../../i18n'
import { isDraftDirty, makeFileKey, useDraftsStore } from '../../state/drafts'

interface RoleRailProps {
  solutionKey: SolutionKeyDTO
  roles: RoleDTO[]
  activeRole: string
  activeLocale: string
  embedded?: boolean
  onSelect: (roleName: string, locale: string) => void
}

export function RoleRail({
  solutionKey,
  roles,
  activeRole,
  activeLocale,
  embedded = false,
  onSelect,
}: RoleRailProps) {
  const { t } = useI18n()
  const drafts = useDraftsStore((s) => s.drafts)

  const listBody = (
    <div className="flex-1 space-y-2 overflow-y-auto p-2.5">
      {roles.map((role) => {
        const isRoleActive = role.name === activeRole
        const undeclaredCount = role.consistency.undeclared?.length ?? 0
        const digestFresh = role.contract ? role.contract.digest_fresh : true

        return (
          <div
            key={role.name}
            className={`rounded-lg border p-2.5 transition-colors ${
              isRoleActive
                ? 'border-[var(--border-strong)] bg-[var(--bg-elevated)]'
                : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)]'
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="truncate font-mono text-xs font-semibold text-[var(--text-primary)]">
                {role.name}
              </span>
              {!digestFresh ? (
                <span title="Contract digest stale">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[var(--amber)]" />
                </span>
              ) : (
                <span title="Contract digest fresh">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--emerald)]" />
                </span>
              )}
            </div>

            {/* Locale variant pills strictly keyed by (role, locale) */}
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {role.templates.map((tpl) => {
                const active = isRoleActive && tpl.locale === activeLocale
                const fileKey = makeFileKey(
                  solutionKey.repo,
                  solutionKey.package,
                  solutionKey.id,
                  tpl.rel_path,
                )
                const dirty = isDraftDirty(drafts[fileKey])
                const legacyZh =
                  tpl.locale === 'zh-CN' && role.mirror.state === 'legacy_registered_zh'

                return (
                  <button
                    key={`${role.name}:${tpl.locale}`}
                    type="button"
                    onClick={() => onSelect(role.name, tpl.locale)}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] transition-colors cursor-pointer ${
                      active
                        ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <span>{tpl.locale}</span>
                    {dirty && (
                      <span
                        className="h-1.5 w-1.5 rounded-full bg-[var(--amber)]"
                        title={t('designer.unsaved')}
                      />
                    )}
                    {legacyZh && (
                      <span
                        title={t('designer.legacyZhTooltip')}
                        className={`inline-flex items-center gap-0.5 rounded px-1 py-0 text-[9px] font-sans font-medium ${
                          active
                            ? 'bg-black/15 text-current'
                            : 'bg-[var(--amber-bg)] text-[var(--amber)]'
                        }`}
                      >
                        <Lock className="h-2.5 w-2.5" />
                        {t('designer.readOnly')}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-1">
              <Badge tone="neutral">{role.contract?.inputs.length ?? 0} in</Badge>
              <Badge tone="neutral">{role.fixtures.total} fix</Badge>
              {undeclaredCount > 0 && <Badge tone="amber">{undeclaredCount} undef</Badge>}
              {role.mirror.state === 'stale' && <Badge tone="amber">zh stale</Badge>}
            </div>
          </div>
        )
      })}
    </div>
  )

  if (embedded) {
    return <div className="flex min-h-0 flex-1 flex-col">{listBody}</div>
  }

  return (
    <aside className="flex w-52 shrink-0 flex-col border-r border-[var(--border-hairline)] bg-[var(--bg-panel)]">
      <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-3 py-2.5">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          <Layers className="h-3.5 w-3.5" />
          Roles ({roles.length})
        </span>
        <span className="font-mono text-[10px] text-[var(--text-muted)]">(role, locale)</span>
      </div>
      {listBody}
    </aside>
  )
}
