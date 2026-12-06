import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Crown,
  GitFork,
  Layers,
  Loader2,
} from 'lucide-react'
import type { RemoteCatalogItemDTO } from '../../api/types.gen'
import {
  CreativeIconBadge,
  getCategoryIconSpec,
} from '../../components/icons/CreativeIcon'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { useI18n, type StudioLocale } from '../../i18n'

export function formatModelChip(model: string, locale: StudioLocale): string {
  const isZh = locale === 'zh-CN'
  switch (model.toLowerCase()) {
    case 'kling_seedance':
    case 'kling':
      return isZh ? '可灵' : 'Kling'
    case 'midjourney':
    case 'mj':
      return 'MJ'
    case 'flux':
      return 'Flux'
    case 'eikona_scaena':
    case 'eikona':
      return 'Eikona'
    case 'comfyui':
      return 'ComfyUI'
    default:
      return model
  }
}

export function renderRemoteTierBadge(tier: string, isZh: boolean) {
  switch (tier.toLowerCase()) {
    case 'pro':
      return (
        <Badge tone="amber" className="font-semibold">
          <Crown className="h-3 w-3" />
          <span>Pro</span>
        </Badge>
      )
    case 'team':
      return <Badge tone="info">{isZh ? '团队' : 'Team'}</Badge>
    case 'free':
      return <Badge tone="emerald">{isZh ? '免费' : 'Free'}</Badge>
    default:
      return <Badge tone="neutral">{isZh ? '社区' : 'Community'}</Badge>
  }
}

interface RemotePackCardProps {
  item: RemoteCatalogItemDTO
  expanded: boolean
  writeDisabled: boolean
  busyDrama: boolean
  busyFork: boolean
  anyBusy: boolean
  onToggleExpand: () => void
  onInstallAsDrama: () => void
  onForkToLocal: () => void
}

export function RemotePackCard({
  item,
  expanded,
  writeDisabled,
  busyDrama,
  busyFork,
  anyBusy,
  onToggleExpand,
  onInstallAsDrama,
  onForkToLocal,
}: RemotePackCardProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
  const catSpec = getCategoryIconSpec(item.category || item.package)

  return (
    <article
      data-testid={`remote-pack-card-${item.id}`}
      className="weft-card flex flex-col justify-between gap-4 rounded-3xl p-5"
    >
      <div className="space-y-3">
        <div className="flex min-w-0 items-start gap-3">
          <CreativeIconBadge
            icon={item.icon || catSpec.icon}
            accent={item.tier === 'pro' ? 'amber' : catSpec.accent}
            size="md"
          />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="text-[15px] font-semibold leading-snug text-[var(--text-primary)]">
                {item.title || item.name}
              </h3>
              {renderRemoteTierBadge(item.tier, isZh)}
              {item.installed && (
                <Badge tone="emerald">
                  <CheckCircle2 className="h-3 w-3" />
                  {isZh ? '已安装' : 'Installed'}
                </Badge>
              )}
            </div>
            <div className="flex items-center gap-2 font-mono text-[10px] text-[var(--text-muted)]">
              {item.version && <span>v{item.version}</span>}
              {item.roles_count !== undefined && (
                <span className="inline-flex items-center gap-1">
                  <Layers className="h-3 w-3" />
                  {item.roles_count} {isZh ? '角色' : 'roles'}
                </span>
              )}
            </div>
          </div>
        </div>

        {item.summary && (
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">{item.summary}</p>
        )}

        {item.target_models && item.target_models.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {item.target_models.map((m) => (
              <span
                key={m}
                className="rounded-full bg-[var(--bg-well)] px-2.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]"
              >
                {formatModelChip(m, locale)}
              </span>
            ))}
          </div>
        )}

        {item.preview_prompt && (
          <div className="rounded-2xl bg-[var(--bg-well)] px-3 py-2">
            <button
              type="button"
              onClick={onToggleExpand}
              className="flex w-full items-center justify-between text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <span>{t('templates.previewPrompt')}</span>
              {expanded ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
            {expanded && (
              <pre className="mt-2 max-h-36 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-[var(--text-primary)]">
                {item.preview_prompt}
              </pre>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button
          variant="primary"
          size="sm"
          disabled={writeDisabled || anyBusy}
          data-testid={`install-drama-btn-${item.id}`}
          onClick={onInstallAsDrama}
          className="flex-1 justify-center"
        >
          {busyDrama ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Clapperboard className="h-3.5 w-3.5" />
          )}
          <span>{t('templates.installAsDrama')}</span>
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={writeDisabled || anyBusy}
          data-testid={`install-fork-btn-${item.id}`}
          onClick={onForkToLocal}
        >
          {busyFork ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <GitFork className="h-3.5 w-3.5" />
          )}
          <span>{t('templates.forkToLocalRepo')}</span>
        </Button>
      </div>
    </article>
  )
}
