import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Check, Search } from 'lucide-react'
import type { DesignSystemDTO } from '../../api/endpoints/prototypes'
import { host } from '../../host'
import { useV3InteropT } from '../../i18n/v3InteropCopy'
import { useUIStore } from '../../state/ui'
import { formatRatio } from '../ai/v3SpecimenModel'
import { contrastPairs, primaryFamily, specimenColors, specimenRadii, systemMetaLabels, type ContrastPair } from './designSpecimenModel'

/** `c` at `pct`% over nothing: a tint of one of the system's own colours. */
const mix = (c: string, pct: number) => `color-mix(in oklab, ${c} ${pct}%, transparent)`

/**
 * A design system shown in itself: on its ground, in its ink, its letters and its corners. The colours copy what they are,
 * the pairs of text and ground say whether they can be read. All of it comes from the list, so another system is there at once.
 */
export function DesignSpecimenBoard({ ds }: { ds: DesignSystemDTO }) {
  const t = useV3InteropT()
  const c = ds.tokens?.colors ?? {}
  const type = ds.tokens?.typography ?? {}
  const shape = ds.tokens?.shape ?? {}
  const ground = c.bg || 'var(--bg-surface)'
  const ink = c.ink || 'var(--ink)'
  const look = {
    '--sys-ground': ground, '--sys-surface': c.surface || ground, '--sys-ink': ink, '--sys-muted': c.ink_muted || ink, '--sys-line': c.line || mix(ink, 14),
    '--sys-primary': c.primary || ink, '--sys-on-primary': c.primary_fg || ground, '--sys-ok': c.ok || c.accent || c.primary || ink, '--sys-danger': c.danger || ink,
    '--sys-display': type.display_font || 'var(--font-serif)', '--sys-body': type.body_font || 'var(--font-sans)', '--sys-mono': type.mono_font || 'var(--font-mono)',
    '--sys-corner': shape.radius_sm || '8px',
  } as CSSProperties
  const faces = [
    { key: 'spec.display', stack: type.display_font, font: 'var(--sys-display)' },
    { key: 'spec.body', stack: type.body_font, font: 'var(--sys-body)' },
    { key: 'spec.mono', stack: type.mono_font, font: 'var(--sys-mono)' },
  ] as const
  const colors = specimenColors(ds)
  const pairs = contrastPairs(ds)
  const radii = specimenRadii(ds)

  return (
    <section key={ds.id} data-testid="ds-specimen-preview" className="weft-specimen" style={look}>
      <header>
        <h3>{ds.name}</h3>
        <p>{ds.summary || ds.category}</p>
        <small>{systemMetaLabels(ds, t).join(' · ')}</small>
      </header>

      <div className="weft-specimen-part">
        <h4>{t('spec.type')}</h4>
        <div>
          <p className="weft-specimen-line">{t('spec.pangram')}</p>
          <p className="weft-specimen-text">{t('spec.bodySample')}</p>
          <dl>{faces.map((face) => <div key={face.key}><dt>{t(face.key)}</dt><dd style={{ fontFamily: face.font }}>{primaryFamily(face.stack) || '—'}</dd></div>)}</dl>
        </div>
      </div>

      <div className="weft-specimen-part">
        <h4>{t('spec.components')}</h4>
        <div className="weft-specimen-controls">
          <span data-kind="primary">{t('spec.primary')}</span>
          <span data-kind="secondary">{t('spec.secondary')}</span>
          <span data-kind="field"><Search size={14} aria-hidden="true" />{t('spec.input')}</span>
          <span data-kind="state"><i />{t('spec.badge')}</span>
        </div>
      </div>

      {colors.length > 0 && (
        <div className="weft-specimen-part">
          <h4>{t('spec.palette')}</h4>
          <ul className="weft-specimen-colors">{colors.map((s) => <ColorChip key={s.key} name={s.key} hex={s.hex} />)}</ul>
        </div>
      )}
      {pairs.length > 0 && (
        <div className="weft-specimen-part">
          <h4>{t('spec.contrast')}</h4>
          <ul>{pairs.map((pair) => <ContrastRow key={pair.key} pair={pair} />)}</ul>
        </div>
      )}
      {radii.length > 0 && (
        <div className="weft-specimen-part">
          <h4>{t('spec.shape')}</h4>
          <ul className="weft-specimen-corners">{radii.map(([name, value]) => <li key={name}><i style={{ borderRadius: value }} />{name} · {value}</li>)}</ul>
        </div>
      )}
    </section>
  )
}

/** A colour of the system. Pressing it copies its value. */
function ColorChip({ name, hex }: { name: string; hex: string }) {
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
    <li data-testid={`ds-chip-${name}`}>
      <button type="button" aria-label={t('spec.copyHex', { hex: `${name} ${hex}` })} onClick={() => void copy()}>
        <i style={{ background: hex }} />
        <b>{name}</b>
        <small>{copied && <Check size={11} aria-hidden="true" />}{hex.toUpperCase()}</small>
      </button>
    </li>
  )
}

function ContrastRow({ pair }: { pair: ContrastPair }) {
  const t = useV3InteropT()
  const good = pair.grade === 'AA' || pair.grade === 'AAA'
  const word = pair.grade === 'fail' ? t('spec.fail') : pair.grade === 'AA-large' ? t('spec.largeOnly') : pair.grade
  return (
    <li data-testid={`ds-contrast-${pair.key.replace('spec.', '')}`} data-grade={pair.grade} className="weft-specimen-pair">
      <span aria-hidden="true" style={{ background: pair.bg, color: pair.fg }}>Aa</span>
      <span>{t(pair.key)}</span>
      <code>{formatRatio(pair.ratio)}</code>
      <b data-tone={good ? 'ok' : pair.grade === 'fail' ? 'bad' : undefined}>{word}</b>
    </li>
  )
}
