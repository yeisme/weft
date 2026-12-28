import { useRef, useState } from 'react'
import { Checkbox } from '../../components/ui/Checkbox'
import { useDocsT } from '../../i18n/m18DocsCopy'
import { HeaderIconBtn, HeaderPopoverSurface } from './BuildHeaderOverflowMenu'
import {
  DOC_SIZE_METRICS,
  useDocTypography,
  type DocFamily,
  type DocMeasure,
  type DocSize,
  type DocTypography,
} from './docTypography'

type Option<T extends string | number> = { value: T; labelKey: Parameters<ReturnType<typeof useDocsT>>[0] }

const FAMILIES: readonly Option<DocFamily>[] = [
  { value: 'sans', labelKey: 'typographyFamilySans' },
  { value: 'serif', labelKey: 'typographyFamilySerif' },
  { value: 'mono', labelKey: 'typographyFamilyMono' },
]
const SIZES: readonly Option<DocSize>[] = [
  { value: 'compact', labelKey: 'typographySizeCompact' },
  { value: 'comfortable', labelKey: 'typographySizeComfortable' },
  { value: 'generous', labelKey: 'typographySizeGenerous' },
]
const MEASURES: readonly Option<DocMeasure>[] = [
  { value: 680, labelKey: 'typographyMeasureNarrow' },
  { value: 820, labelKey: 'typographyMeasureWide' },
  { value: 100, labelKey: 'typographyMeasureFull' },
]

const FONT_CLASS: Record<DocFamily, string> = { sans: 'font-sans', serif: 'font-serif', mono: 'font-mono' }

function RadioRow<T extends string | number>({ name, label, options, value, onChange, faceOf }: {
  name: string
  label: string
  options: readonly Option<T>[]
  value: T
  onChange: (next: T) => void
  /** Each family previews in its own face. */
  faceOf?: (value: T) => string
}) {
  const dt = useDocsT()
  return (
    <div className="flex items-center gap-3">
      <span className="w-8 shrink-0 text-[13px] text-[var(--ink-2)]">{label}</span>
      <div role="radiogroup" aria-label={label} data-testid={`doc-typography-${name}`} className="weft-seg min-w-0 flex-1">
        {options.map((opt) => (
          <button key={String(opt.value)} type="button" role="radio" aria-checked={opt.value === value} data-testid={`doc-typography-${name}-${opt.value}`} onClick={() => onChange(opt.value)} className="!px-2">
            <span className={faceOf?.(opt.value)}>{dt(opt.labelKey)}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

/**
 * `Aa`: the typeface, size and line length of the page, kept in `weft-doc-typography:v1`, and whether only the paragraph
 * under the cursor stays dark while writing.
 */
export function DocumentTypographyPopover({ paragraphFocus, onParagraphFocusChange }: { paragraphFocus: boolean; onParagraphFocusChange: (next: boolean) => void }) {
  const dt = useDocsT()
  const [typo, setTypo] = useDocTypography()
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const patch = (next: Partial<DocTypography>) => setTypo({ ...typo, ...next, v: 1 })
  const metrics = DOC_SIZE_METRICS[typo.size]

  return (
    <HeaderPopoverSurface open={open} onClose={() => setOpen(false)} triggerRef={triggerRef} role="dialog" width={312} ariaLabel={dt('typographyAppearance')} testId="doc-typography-popover"
      trigger={
        <HeaderIconBtn ref={triggerRef} testId="build-typography-trigger" label={dt('typographyAppearance')} onClick={() => setOpen((v) => !v)} aria-haspopup="dialog" aria-expanded={open}>
          <span className="text-[14px] font-semibold leading-none">Aa</span>
        </HeaderIconBtn>
      }>
      <p data-testid="doc-typography-sample" className={`${FONT_CLASS[typo.family]} mb-3 rounded-[10px] bg-[var(--bg-well)] px-3.5 py-3 text-[var(--ink)]`} style={{ fontSize: Math.max(12, metrics.px - 2), lineHeight: metrics.leading }}>
        {dt('typographyPreview')}
      </p>
      <div className="space-y-2">
        <RadioRow name="family" label={dt('typographyFamily')} options={FAMILIES} value={typo.family} onChange={(family) => patch({ family })} faceOf={(family) => FONT_CLASS[family]} />
        <RadioRow name="size" label={dt('typographySize')} options={SIZES} value={typo.size} onChange={(size) => patch({ size })} />
        <RadioRow name="measure" label={dt('typographyMeasure')} options={MEASURES} value={typo.measure} onChange={(measure) => patch({ measure })} />
      </div>
      <Checkbox tone="signal" dataTestId="doc-typography-paragraph-focus" checked={paragraphFocus} onCheckedChange={onParagraphFocusChange} label={dt('typographyParagraphFocus')} className="mt-3" />
    </HeaderPopoverSurface>
  )
}
