import { useNavigate } from 'react-router-dom'
import { buildVaultUrl } from '../../app/router'
import { CreativeIconBadge } from '../../components/icons/CreativeIcon'
import { useI18n } from '../../i18n'

const FALLBACK_SPECTRUM = [
  '#1C2430',
  '#3A4F66',
  '#C9A66B',
  '#34D399',
  '#7C6FA6',
  '#E07A5F',
  '#4EA8DE',
  '#D8CFC4',
]

interface VaultSpectrumCardProps {
  spectrum: string[]
  qa: { approved: number; pending: number; rejected: number }
  aspects: { square: number; landscape: number; wide: number; portrait: number }
}

export function VaultSpectrumCard({ spectrum, qa, aspects }: VaultSpectrumCardProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
  const navigate = useNavigate()

  const colors = (spectrum.length > 0 ? spectrum : FALLBACK_SPECTRUM).slice(0, 8)
  const qaTotal = Math.max(0, qa.approved + qa.pending + qa.rejected)
  const approvedPct = qaTotal > 0 ? Math.round((qa.approved / qaTotal) * 100) : 0
  const pendingPct = qaTotal > 0 ? Math.round((qa.pending / qaTotal) * 100) : 0
  const rejectedPct = qaTotal > 0 ? Math.max(0, 100 - approvedPct - pendingPct) : 0

  const aspectRows = [
    { id: 'square', label: isZh ? '方图 1:1' : 'Square', count: aspects.square, color: '#e2b166' },
    { id: 'portrait', label: isZh ? '竖图' : 'Portrait', count: aspects.portrait, color: '#a78bfa' },
    { id: 'wide', label: isZh ? '宽屏 16:9' : 'Wide', count: aspects.wide, color: '#60a5fa' },
    { id: 'landscape', label: isZh ? '横幅' : 'Landscape', count: aspects.landscape, color: '#2dd4bf' },
  ]
  const maxAspect = Math.max(1, ...aspectRows.map((a) => a.count))

  return (
    <section
      data-testid="vault-spectrum-card"
      className="weft-card flex flex-col justify-between gap-4 rounded-3xl p-5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <CreativeIconBadge icon="palette" accent="teal" size="sm" />
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {t('overview.chartVaultSpectrum')}
            </h2>
            <p className="text-[11px] text-[var(--text-muted)]">
              {t('overview.chartVaultSpectrumSub')}
            </p>
          </div>
        </div>
        <span className="font-mono text-xs tabular-nums text-[var(--emerald)]">
          {approvedPct}% QA
        </span>
      </div>

      {/* Continuous Clickable 8-Color Spectrum Bar */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
          <span>{isZh ? '点击色块直达暗房色系检索' : 'Click any swatch to filter Darkroom'}</span>
          <span className="font-mono text-[10px] text-[var(--text-muted)]">
            {colors.length} {isZh ? '主色' : 'tones'}
          </span>
        </div>
        <div className="flex h-10 w-full overflow-hidden rounded-2xl ring-1 ring-[var(--border-hairline)]">
          {colors.map((hex, idx) => (
            <button
              key={`${hex}-${idx}`}
              type="button"
              data-testid={`spectrum-swatch-${idx}`}
              title={isZh ? `按主色 ${hex.toUpperCase()} 筛选视觉暗房` : `Filter Darkroom by ${hex.toUpperCase()}`}
              aria-label={`Filter vault by color ${hex}`}
              onClick={() => navigate(buildVaultUrl({ color: hex }))}
              className="group relative flex-1 transition-all duration-150 hover:flex-[1.55] focus-visible:z-10 cursor-pointer"
              style={{ backgroundColor: hex }}
            >
              <span className="pointer-events-none absolute inset-x-0 bottom-1 text-center font-mono text-[9px] font-semibold text-white opacity-0 drop-shadow transition-opacity group-hover:opacity-100">
                {hex.toUpperCase()}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* QA Approval Horizontal Progress Gauge */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-[var(--text-secondary)]">{t('overview.vaultQaGauge')}</span>
          <span className="tabular-nums text-[var(--text-muted)]">
            {isZh
              ? `通过 ${qa.approved} · 待审 ${qa.pending} · 拒绝 ${qa.rejected}`
              : `Approved ${qa.approved} · Pending ${qa.pending} · Rejected ${qa.rejected}`}
          </span>
        </div>
        <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-well)]">
          {qaTotal > 0 ? (
            <>
              <div
                className="h-full bg-[var(--emerald)] transition-all"
                style={{ width: `${approvedPct}%` }}
              />
              <div
                className="h-full bg-[var(--amber)] transition-all"
                style={{ width: `${pendingPct}%` }}
              />
              <div
                className="h-full bg-[var(--danger)] transition-all"
                style={{ width: `${rejectedPct}%` }}
              />
            </>
          ) : (
            <div className="h-full w-full bg-[var(--bg-hover)]/40" />
          )}
        </div>
      </div>

      {/* Aspect Ratio Mini Bars */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {aspectRows.map((row) => (
          <button
            key={row.id}
            type="button"
            onClick={() => navigate(buildVaultUrl({ aspect: row.id }))}
            className="space-y-1.5 rounded-xl bg-[var(--bg-well)] px-2.5 py-2 text-left transition-colors hover:bg-[var(--bg-hover)]/75 cursor-pointer"
          >
            <div className="flex items-center justify-between text-[10px]">
              <span className="truncate text-[var(--text-secondary)]">{row.label}</span>
              <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                {row.count}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-canvas)]">
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${Math.round((row.count / maxAspect) * 100)}%`,
                  backgroundColor: row.color,
                }}
              />
            </div>
          </button>
        ))}
      </div>
    </section>
  )
}
