import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Check, Search } from 'lucide-react'
import type { DesignSystemDTO } from '../../api/endpoints/prototypes'
import { host } from '../../host'
import { useV3InteropT, type V3InteropT } from '../../i18n/v3InteropCopy'
import { useUIStore } from '../../state/ui'
import { formatRatio } from '../ai/v3SpecimenModel'
import { contrastPairs, primaryFamily, specimenColors, specimenRadii, systemMetaLabels, type ContrastPair } from './designSpecimenModel'

/** `c` at `pct`% over nothing: a tint of one of the system's own colours. */
const mix = (c: string, pct: number) => `color-mix(in oklab, ${c} ${pct}%, transparent)`

/**
 * The live specimen of a design system, printed in its own world: its ground, ink, type faces and
 * radii, with its palette as paint chips that cascade in and copy their hex, its four text pairs graded
 * against WCAG 2.1, and a small component sheet. Everything comes from the cached system, so switching
 * systems swaps the board at once (no request); the board re-keys and settles in.
 */
export function DesignSpecimenBoard({ ds }: { ds: DesignSystemDTO }) {
  const t = useV3InteropT()
  const c = ds.tokens?.colors ?? {}
  const typo = ds.tokens?.typography ?? {}
  const shape = ds.tokens?.shape ?? {}
  const bg = c.bg || 'var(--bg-surface)'
  const surface = c.surface || bg
  const ink = c.ink || 'var(--ink)'
  const muted = c.ink_muted || ink
  const line = c.line || mix(ink, 14)
  const display = typo.display_font || 'var(--font-serif)'
  const body = typo.body_font || 'var(--font-sans)'
  const mono = typo.mono_font || 'var(--font-mono)'
  const radiusCard = shape.radius_md || shape.radius_lg || '12px'
  const colors = specimenColors(ds)
  const pairs = contrastPairs(ds)
  const radii = specimenRadii(ds)
  const faces = [
    { key: 'spec.display', stack: typo.display_font, font: display },
    { key: 'spec.body', stack: typo.body_font, font: body },
    { key: 'spec.mono', stack: typo.mono_font, font: mono },
  ] as const
  const label: CSSProperties = { fontFamily: mono, fontSize: 10, letterSpacing: '0.12em', textTransform: 'uppercase', color: muted }

  return (
    <section
      key={ds.id}
      data-testid="ds-specimen-preview"
      className="v3-swap @container overflow-hidden rounded-[16px]"
      style={{ backgroundColor: bg, color: ink, fontFamily: body, boxShadow: `0 0 0 1px ${line}` }}
    >
      <header className="space-y-1.5 px-5 pb-4 pt-5" style={{ borderBottom: `1px solid ${line}` }}>
        <div style={label}>{systemMetaLabels(ds, t).join(' · ')}</div>
        <h3 style={{ fontFamily: display, fontSize: 26, lineHeight: 1.15, fontWeight: 600, letterSpacing: '-0.012em' }}>{ds.name}</h3>
        {(ds.summary || ds.category) && (
          <p className="max-w-[64ch] text-[12px] leading-relaxed" style={{ color: muted }}>
            {ds.summary || ds.category}
          </p>
        )}
      </header>

      <div className="grid grid-cols-1 @min-[600px]:grid-cols-2" style={{ borderBottom: `1px solid ${line}` }}>
        <div className="space-y-3 px-5 py-4">
          <div style={label}>{t('spec.type')}</div>
          <div className="flex items-center gap-5">
            <span aria-hidden="true" style={{ fontFamily: display, fontSize: 68, lineHeight: 0.9, fontWeight: 600, letterSpacing: '-0.03em' }}>
              Aa
            </span>
            {/* Each family is named in its own face. */}
            <dl className="min-w-0 flex-1 space-y-0.5 text-[11.5px]">
              {faces.map((f) => (
                <div key={f.key} className="flex min-w-0 items-baseline gap-2">
                  <dt className="w-10 shrink-0" style={{ color: muted, fontSize: 10.5 }}>
                    {t(f.key)}
                  </dt>
                  <dd className="min-w-0 truncate" style={{ fontFamily: f.font }}>
                    {primaryFamily(f.stack) || '—'}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
          <p style={{ fontFamily: display, fontSize: 20, lineHeight: 1.3, fontWeight: 500 }}>{t('spec.pangram')}</p>
          <p className="text-[12.5px] leading-relaxed" style={{ color: muted }}>
            {t('spec.bodySample')}
          </p>
        </div>
        <ComponentSheet ds={ds} t={t} radiusCard={radiusCard} line={line} ink={ink} muted={muted} surface={surface} bg={bg} display={display} />
      </div>

      {colors.length > 0 && (
        <div className="space-y-2.5 px-5 py-4" style={{ borderBottom: `1px solid ${line}` }}>
          <div style={label}>{t('spec.palette')}</div>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-2">
            {colors.map((s, i) => (
              <ColorChip key={`${ds.id}-${s.key}`} name={s.key} hex={s.hex} index={i} line={line} surface={surface} ink={ink} muted={muted} mono={mono} />
            ))}
          </ul>
        </div>
      )}

      <div className="grid grid-cols-1 gap-x-6 gap-y-4 px-5 py-4 @min-[600px]:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        {pairs.length > 0 && (
          <div className="space-y-2">
            <div style={label}>{t('spec.contrast')}</div>
            <ul className="space-y-1.5">
              {pairs.map((p) => (
                <ContrastRow key={p.key} pair={p} t={t} ink={ink} muted={muted} line={line} ok={c.ok} danger={c.danger} mono={mono} />
              ))}
            </ul>
          </div>
        )}
        {radii.length > 0 && (
          <div className="space-y-2">
            <div style={label}>{t('spec.shape')}</div>
            <div className="flex items-end gap-3">
              {radii.map(([name, value]) => (
                <div key={name} className="flex flex-col items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="block h-11 w-11"
                    style={{ borderRadius: value, backgroundColor: surface, boxShadow: `inset 0 0 0 1.5px ${c.primary || ink}` }}
                  />
                  <span style={{ fontFamily: mono, fontSize: 10, color: muted }}>
                    {name} · {value}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  )
}

function ComponentSheet({
  ds,
  t,
  radiusCard,
  line,
  ink,
  muted,
  surface,
  bg,
  display,
}: {
  ds: DesignSystemDTO
  t: V3InteropT
  radiusCard: string
  line: string
  ink: string
  muted: string
  surface: string
  bg: string
  display: string
}) {
  const c = ds.tokens?.colors ?? {}
  const radiusBtn = ds.tokens?.shape?.radius_sm || '8px'
  const primary = c.primary || ink
  const badge = c.ok || c.accent || primary
  return (
    <div className="px-5 py-4 @min-[600px]:border-l" style={{ borderColor: line }}>
      <div className="mb-3 text-[10px] uppercase tracking-[0.12em]" style={{ color: muted, fontFamily: ds.tokens?.typography?.mono_font || 'var(--font-mono)' }}>
        {t('spec.components')}
      </div>
      <div className="space-y-3 p-4" style={{ backgroundColor: surface, borderRadius: radiusCard, boxShadow: `0 0 0 1px ${line}, 0 6px 18px -12px ${mix(ink, 45)}` }}>
        <div className="flex items-center justify-between gap-2">
          <span style={{ fontFamily: display, fontSize: 15, fontWeight: 600 }}>{t('spec.cardTitle')}</span>
          <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium" style={{ color: badge, backgroundColor: mix(badge, 14) }}>
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: badge }} />
            {t('spec.badge')}
          </span>
        </div>
        <div className="flex h-8 items-center gap-2 px-2.5 text-[11.5px]" style={{ backgroundColor: bg, borderRadius: radiusBtn, boxShadow: `inset 0 0 0 1px ${line}`, color: muted }}>
          <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {t('spec.input')}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="px-3 py-1.5 text-[11.5px] font-semibold" style={{ backgroundColor: primary, color: c.primary_fg || bg, borderRadius: radiusBtn }}>
            {t('spec.primary')}
          </span>
          <span className="px-3 py-1.5 text-[11.5px] font-medium" style={{ color: ink, borderRadius: radiusBtn, boxShadow: `inset 0 0 0 1px ${line}` }}>
            {t('spec.secondary')}
          </span>
        </div>
      </div>
    </div>
  )
}

/** A paint chip in the system's palette; it cascades in with its neighbours and copies its hex. */
function ColorChip({
  name,
  hex,
  index,
  line,
  surface,
  ink,
  muted,
  mono,
}: {
  name: string
  hex: string
  index: number
  line: string
  surface: string
  ink: string
  muted: string
  mono: string
}) {
  const t = useV3InteropT()
  const pushToast = useUIStore((s) => s.pushToast)
  const [copied, setCopied] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const copy = async () => {
    try {
      await host.copyText(hex)
      setCopied(true)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setCopied(false), 1400)
      pushToast({ tone: 'success', title: t('spec.hexCopied', { hex }) })
    } catch {
      pushToast({ tone: 'error', title: t('common.copyFailed') })
    }
  }
  return (
    <li data-testid={`ds-chip-${name}`} className="v3-rise" style={{ '--v3-i': index } as CSSProperties}>
      <button
        type="button"
        aria-label={t('spec.copyHex', { hex: `${name} ${hex}` })}
        onClick={() => void copy()}
        className="v3-lift flex w-full cursor-pointer flex-col overflow-hidden text-left"
        style={{ backgroundColor: surface, borderRadius: 10, boxShadow: `0 0 0 1px ${line}, 0 2px 6px -4px ${mix(ink, 50)}` }}
      >
        <span className="block h-10 w-full" style={{ backgroundColor: hex, boxShadow: `inset 0 -1px 0 ${line}` }} />
        <span className="block px-2 py-1.5">
          <span className="block truncate text-[10.5px] font-semibold" style={{ color: ink }}>
            {name}
          </span>
          <span className="flex items-center gap-1" style={{ fontFamily: mono, fontSize: 10, color: muted }}>
            {copied && <Check className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />}
            {hex.toUpperCase()}
          </span>
        </span>
      </button>
    </li>
  )
}

function ContrastRow({
  pair,
  t,
  ink,
  muted,
  line,
  ok,
  danger,
  mono,
}: {
  pair: ContrastPair
  t: V3InteropT
  ink: string
  muted: string
  line: string
  ok?: string
  danger?: string
  mono: string
}) {
  const pass = pair.grade === 'AA' || pair.grade === 'AAA'
  const gradeLabel = pair.grade === 'fail' ? t('spec.fail') : pair.grade === 'AA-large' ? t('spec.largeOnly') : pair.grade
  const mark = pass ? ok || ink : pair.grade === 'fail' ? danger || ink : muted
  return (
    <li data-testid={`ds-contrast-${pair.key.replace('spec.', '')}`} data-grade={pair.grade} className="flex items-center gap-2.5">
      <span
        aria-hidden="true"
        className="flex h-7 w-10 shrink-0 items-center justify-center rounded-[7px] text-[13px] font-semibold"
        style={{ backgroundColor: pair.bg, color: pair.fg, boxShadow: `inset 0 0 0 1px ${line}` }}
      >
        Aa
      </span>
      <span className="min-w-0 flex-1 truncate text-[11.5px]" style={{ color: ink }}>
        {t(pair.key)}
      </span>
      <span style={{ fontFamily: mono, fontSize: 11, color: ink }}>{formatRatio(pair.ratio)}</span>
      <span className="inline-flex min-w-[56px] items-center justify-end gap-1 text-[10.5px] font-semibold" style={{ color: ink }}>
        <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: mark }} />
        {gradeLabel}
      </span>
    </li>
  )
}
