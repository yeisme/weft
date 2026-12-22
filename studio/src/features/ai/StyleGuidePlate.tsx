import type { CSSProperties, ReactNode } from 'react'
import type { StyleGuideDTO } from '../../api/endpoints/v3Interop'
import type { V3InteropT } from '../../i18n/v3InteropCopy'
import { specimenPalette, specimenRecipe, type SpecimenFace, type SpecimenMotif, type SpecimenPalette } from './v3SpecimenModel'

/**
 * A miniature specimen printed in a style guide's own palette and type, so every card looks like the
 * guide it describes. The plate is its own inline-size container: every length is in `cqw`, so the same
 * drawing scales from a 240px card to the preview dialog. Colours come only from the guide's palette
 * (mixed with `transparent`, `black` or `white`); a guide without a palette is drawn in theme tokens.
 */
export function StyleGuidePlate({ guide, t, className = '' }: { guide: StyleGuideDTO; t: V3InteropT; className?: string }) {
  const recipe = specimenRecipe(guide)
  const palette: SpecimenPalette = specimenPalette(guide.palette_hint) ?? {
    ground: 'var(--bg-well)',
    surface: 'var(--bg-surface)',
    ink: 'var(--ink)',
    accent: 'var(--signal)',
    inkDerived: false,
  }
  return (
    <div
      role="img"
      aria-label={t('packs.specimenAria', { name: guide.name })}
      data-motif={recipe.motif}
      className={`v3-plate @container relative aspect-[5/2] w-full overflow-hidden rounded-[10px] ${className}`}
      style={{ backgroundColor: palette.ground, color: palette.ink, fontFamily: FACE[recipe.face] }}
    >
      <div aria-hidden="true" className="absolute inset-0">
        {MOTIFS[recipe.motif](palette)}
      </div>
    </div>
  )
}

const FACE: Record<SpecimenFace, string> = {
  serif: 'var(--font-serif)',
  sans: 'var(--font-sans)',
  mono: 'var(--font-mono)',
}

/** `c` at `pct`% over nothing: a tint of a palette colour that never needs a literal. */
const mix = (c: string, pct: number) => `color-mix(in oklab, ${c} ${pct}%, transparent)`
const cq = (n: number) => `${n}cqw`
const at = (style: CSSProperties): CSSProperties => ({ position: 'absolute', ...style })

const glyph = (size: number, extra: CSSProperties = {}): CSSProperties => ({
  fontSize: cq(size),
  lineHeight: 1,
  fontWeight: 600,
  letterSpacing: '-0.03em',
  ...extra,
})
const micro = (extra: CSSProperties = {}): CSSProperties => ({
  fontFamily: 'var(--font-mono)',
  fontSize: cq(2.9),
  letterSpacing: '0.14em',
  textTransform: 'uppercase',
  opacity: 0.72,
  ...extra,
})

const MOTIFS: Record<SpecimenMotif, (p: SpecimenPalette) => ReactNode> = {
  grid: (p) => (
    <>
      <div style={at({ inset: 0, backgroundImage: `repeating-linear-gradient(to right, ${mix(p.ink, 9)} 0 1px, transparent 1px calc(100% / 12))` })} />
      <div style={at({ left: '5%', top: '11%', width: cq(13), height: cq(1), backgroundColor: p.accent })} />
      <div style={at({ right: '5%', top: '10%', ...micro() })}>01 — Grid</div>
      <div style={at({ left: '4.5%', bottom: '8%', ...glyph(18) })}>Aa</div>
      <div style={at({ right: '5%', bottom: '12%', width: '38%', textAlign: 'right', fontSize: cq(3.2), lineHeight: 1.45, opacity: 0.78 })}>
        Hairline rules, a serif display and generous margins.
      </div>
    </>
  ),
  slate: (p) => (
    <div style={at({ inset: '9% 4%', borderRadius: cq(2.6), backgroundColor: p.surface, boxShadow: `inset 0 1px 0 ${mix(p.ink, 16)}, 0 0 0 1px ${mix(p.ink, 9)}` })}>
      <div style={at({ left: '4%', top: '12%', display: 'flex', gap: cq(1.2) })}>
        {[0, 1, 2].map((i) => (
          <span key={i} style={{ width: cq(1.6), height: cq(1.6), borderRadius: 9999, backgroundColor: mix(p.ink, 26) }} />
        ))}
      </div>
      <div style={at({ left: '4%', right: '4%', top: '30%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: `${cq(1.3)} ${cq(2)}`, borderRadius: cq(1.8), boxShadow: `0 0 0 1px ${p.accent}`, fontSize: cq(3.3) })}>
        <span style={{ opacity: 0.75 }}>Search issues…</span>
        <span style={{ fontFamily: 'var(--font-mono)', color: p.accent }}>⌘K</span>
      </div>
      <div style={at({ left: '4%', bottom: '10%', ...glyph(9) })}>Aa</div>
      <div style={at({ right: '4%', bottom: '16%', width: cq(14), height: cq(1.6), borderRadius: 9999, backgroundColor: p.accent })} />
    </div>
  ),
  linen: (p) => (
    <>
      <div style={at({ inset: 0, backgroundImage: `repeating-linear-gradient(0deg, ${mix(p.ink, 5)} 0 1px, transparent 1px 3px), repeating-linear-gradient(90deg, ${mix(p.ink, 4)} 0 1px, transparent 1px 3px)` })} />
      <div style={at({ left: '5%', right: '5%', top: '44%', height: 1, backgroundImage: `repeating-linear-gradient(to right, ${mix(p.accent, 75)} 0 ${cq(2)}, transparent ${cq(2)} ${cq(3.4)})` })} />
      <div style={at({ left: '5%', bottom: '9%', ...glyph(15, { fontStyle: 'italic', fontWeight: 500 }) })}>Aa</div>
      <div style={at({ right: '7%', top: '12%', width: cq(12), height: cq(12), borderRadius: 9999, backgroundColor: p.accent, boxShadow: `inset 0 -${cq(1)} ${cq(2)} color-mix(in oklab, black 28%, transparent), inset 0 ${cq(0.6)} ${cq(1)} color-mix(in oklab, white 30%, transparent)` })} />
      <div style={at({ right: '6%', bottom: '12%', ...micro({ letterSpacing: '0.1em' }) })}>Linen · Terracotta</div>
    </>
  ),
  brutal: (p) => (
    <>
      <div style={at({ left: '5%', top: '11%', right: '40%', bottom: '17%', border: `2px solid ${p.ink}`, boxShadow: `${cq(1.6)} ${cq(1.6)} 0 ${p.ink}`, backgroundColor: p.ground })}>
        <div style={at({ left: '6%', top: '9%', ...micro({ opacity: 1, fontWeight: 700, letterSpacing: '0.08em' }) })}>Spec//01</div>
        <div style={at({ left: '6%', bottom: '6%', ...glyph(10.5, { fontFamily: 'var(--font-mono)', fontWeight: 700, letterSpacing: '-0.02em' }) })}>AA</div>
      </div>
      <div style={at({ right: '6%', top: '11%', width: cq(11), height: cq(11), backgroundColor: p.accent, border: `2px solid ${p.ink}` })} />
      <div style={at({ right: '6%', bottom: '12%', ...micro({ opacity: 1, fontWeight: 700 }) })}>0px · 2px</div>
    </>
  ),
  bento: (p) => {
    const tile = (extra: CSSProperties): CSSProperties => ({
      borderRadius: cq(3.2),
      backgroundColor: p.surface,
      boxShadow: `0 1px 2px ${mix(p.ink, 9)}, 0 0 0 1px ${mix(p.ink, 6)}`,
      position: 'relative',
      ...extra,
    })
    return (
      <div style={at({ inset: '8% 3.5%', display: 'grid', gridTemplateColumns: '2fr 1fr', gridTemplateRows: '1fr 1fr', gap: cq(1.8) })}>
        <div style={tile({ gridRow: 'span 2', padding: `${cq(2.4)} ${cq(3)}` })}>
          <div style={{ fontSize: cq(3), opacity: 0.6 }}>Active flows</div>
          <div style={glyph(9.5, { fontFamily: 'var(--font-sans)', letterSpacing: '-0.04em', marginTop: cq(0.8) })}>84.6</div>
          <div style={at({ left: '9%', right: '9%', bottom: '12%', height: '30%', display: 'flex', alignItems: 'flex-end', gap: cq(0.9) })}>
            {[38, 62, 48, 80, 58, 96].map((h, i) => (
              <span key={i} style={{ flex: 1, height: `${h}%`, borderRadius: cq(0.6), backgroundColor: i === 5 ? p.accent : mix(p.accent, 28) }} />
            ))}
          </div>
        </div>
        <div style={tile({ padding: `${cq(1.8)} ${cq(2.4)}` })}>
          <div style={{ fontSize: cq(2.7), opacity: 0.6 }}>Uptime</div>
          <div style={glyph(5.4, { fontFamily: 'var(--font-sans)', marginTop: cq(0.7) })}>99.9%</div>
        </div>
        <div style={tile({ backgroundColor: p.accent, color: p.surface })}>
          <span style={at({ left: cq(2.4), bottom: cq(1.8), fontSize: cq(3), fontWeight: 600 })}>Ship it</span>
          <span style={at({ right: cq(2.2), top: cq(1.2), fontSize: cq(4.6), lineHeight: 1 })}>↗</span>
        </div>
      </div>
    )
  },
  cjk: (p) => (
    <>
      <div style={at({ left: '5%', top: '12%', width: cq(9.5), height: cq(9.5), display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: cq(0.8), backgroundColor: p.accent, color: p.ground, fontSize: cq(5.2), fontWeight: 700 })}>
        印
      </div>
      <div style={at({ left: '5%', bottom: '11%', width: '52%', fontSize: cq(3.2), lineHeight: 1.75, opacity: 0.78 })}>Songti × PingFang · 1.75 行高 · 标点不悬首</div>
      <div style={at({ left: '64%', top: '10%', bottom: '10%', width: 1, backgroundColor: mix(p.ink, 18) })} />
      <div style={at({ right: '7%', top: '10%', writingMode: 'vertical-rl', ...glyph(7.6, { letterSpacing: '0.12em', fontWeight: 600 }) })}>经纬成章</div>
    </>
  ),
  ledger: (p) => (
    <div style={at({ inset: '10% 5%', fontVariantNumeric: 'tabular-nums lining-nums', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' })}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
        <span style={glyph(9, { fontFamily: 'var(--font-sans)', letterSpacing: '-0.02em' })}>12,480.00</span>
        <span style={{ fontSize: cq(3.3), fontWeight: 600, color: p.accent, padding: `${cq(0.4)} ${cq(1.6)}`, borderRadius: 9999, backgroundColor: mix(p.accent, 12) }}>+4.2%</span>
      </div>
      {[
        ['Inflow', '+1,284.00', true],
        ['Fees', '−32.50', false],
      ].map(([label, value, up]) => (
        <div key={String(label)} style={{ display: 'flex', justifyContent: 'space-between', fontSize: cq(3.4), paddingTop: cq(1.2), borderTop: `1px solid ${mix(p.ink, 12)}` }}>
          <span style={{ opacity: 0.65 }}>{label}</span>
          <span style={{ fontWeight: 600, color: up ? p.accent : undefined }}>{value}</span>
        </div>
      ))}
    </div>
  ),
  folio: (p) => (
    <>
      {[0, 1, 2].map((i) => (
        <div key={i} style={at({ left: `${6 + i * 18}%`, top: `${8 + i * 3}%`, width: '20%', height: '20%', borderRadius: `${cq(1.6)} ${cq(1.6)} 0 0`, backgroundColor: mix(p.ink, 6 + i * 4), boxShadow: `inset 0 1px 0 ${mix(p.ink, 10)}` })} />
      ))}
      <div style={at({ left: '4%', right: '4%', top: '24%', bottom: '7%', borderRadius: cq(1.6), backgroundColor: p.ground, boxShadow: `0 ${cq(0.6)} ${cq(2)} ${mix(p.ink, 16)}, 0 0 0 1px ${mix(p.ink, 10)}`, backgroundImage: `repeating-linear-gradient(to bottom, transparent 0 ${cq(4.6)}, ${mix(p.accent, 22)} ${cq(4.6)} calc(${cq(4.6)} + 1px))` })}>
        <div style={at({ left: '5%', bottom: '12%', ...glyph(11) })}>Aa</div>
        <div style={at({ right: '6%', top: '14%', width: cq(10), height: cq(10), borderRadius: 9999, boxShadow: `inset 0 0 0 1.5px ${p.accent}, inset 0 0 0 ${cq(0.9)} ${p.ground}, inset 0 0 0 calc(${cq(0.9)} + 1px) ${mix(p.accent, 55)}`, backgroundColor: p.ground, color: p.accent, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'var(--font-mono)', fontSize: cq(2.6), fontWeight: 700, transform: 'rotate(-8deg)' })}>
          FILED
        </div>
      </div>
    </>
  ),
  terminal: (p) => (
    <div style={at({ inset: '11% 5%', fontFamily: 'var(--font-mono)', fontSize: cq(3.6), lineHeight: 1.62 })}>
      <div style={at({ right: 0, top: 0, display: 'flex', gap: cq(1.1) })}>
        {[p.accent, mix(p.ink, 35), mix(p.ink, 18)].map((c, i) => (
          <span key={i} style={{ width: cq(1.6), height: cq(1.6), borderRadius: 9999, backgroundColor: c }} />
        ))}
      </div>
      <div>
        <span style={{ color: p.accent }}>$</span> weft lint --strict
      </div>
      <div style={{ opacity: 0.6 }}>  a11y ······· ok</div>
      <div style={{ opacity: 0.6 }}>  contrast ··· ok</div>
      <div>
        <span style={{ color: p.accent }}>✓</span> 0 errors{' '}
        <span style={{ display: 'inline-block', width: cq(1.7), height: cq(3.6), verticalAlign: 'middle', backgroundColor: p.ink }} />
      </div>
    </div>
  ),
  gallery: (p) => (
    <>
      <div style={at({ left: '33%', right: '33%', top: '12%', height: '58%', backgroundColor: mix(p.accent, 88), boxShadow: `0 0 0 ${cq(2)} ${p.ground}, 0 0 0 calc(${cq(2)} + 1px) ${mix(p.ink, 14)}, 0 ${cq(2.6)} ${cq(4)} -${cq(1.6)} ${mix(p.ink, 40)}` })} />
      <div style={at({ left: 0, right: 0, bottom: '9%', textAlign: 'center', ...micro({ letterSpacing: '0.18em' }) })}>Untitled — Plate I</div>
    </>
  ),
  plain: (p) => (
    <>
      <div style={at({ left: '5%', bottom: '10%', ...glyph(16) })}>Aa</div>
      <div style={at({ right: '5%', top: '14%', bottom: '14%', width: '30%', display: 'flex', flexDirection: 'column', gap: cq(1.4) })}>
        {[p.ink, p.surface, p.accent].map((c, i) => (
          <span key={i} style={{ flex: 1, borderRadius: cq(1), backgroundColor: c, boxShadow: `0 0 0 1px ${mix(p.ink, 12)}` }} />
        ))}
      </div>
    </>
  ),
}
