import { useRef, useState } from 'react'
import { Check } from 'lucide-react'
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

type Group<T extends string | number> = { value: T; labelKey: Parameters<ReturnType<typeof useDocsT>>[0]; label?: string }

const FAMILY_GROUP: Group<DocFamily>[] = [
  { value: 'sans', labelKey: 'typographyFamilySans' },
  { value: 'serif', labelKey: 'typographyFamilySerif' },
  { value: 'mono', labelKey: 'typographyFamilyMono' },
]
const SIZE_GROUP: Group<DocSize>[] = [
  { value: 'compact', labelKey: 'typographySizeCompact' },
  { value: 'comfortable', labelKey: 'typographySizeComfortable' },
  { value: 'generous', labelKey: 'typographySizeGenerous' },
]
const MEASURE_GROUP: Group<DocMeasure>[] = [
  { value: 680, labelKey: 'typographyMeasureNarrow' },
  { value: 820, labelKey: 'typographyMeasureWide' },
  { value: 100, labelKey: 'typographyMeasureFull' },
]

const FONT_CLASS: Record<DocFamily, string> = { sans: 'font-sans', serif: 'font-serif', mono: 'font-mono' }

function RadioRow<T extends string | number>({
  name,
  label,
  options,
  value,
  onChange,
  sampleClass,
}: {
  name: string
  label: string
  options: readonly Group<T>[]
  value: T
  onChange: (next: T) => void
  /** Optional per-option font class so each family option previews in its own face. */
  sampleClass?: (opt: Group<T>) => string
}) {
  const dt = useDocsT()
  return (
    <div className="flex items-center gap-2">
      <span className="w-9 shrink-0 text-[10px] font-medium uppercase tracking-wide text-[var(--ink-3)]">{label}</span>
      <div role="radiogroup" aria-label={label} data-testid={`doc-typography-${name}`} className="flex flex-1 items-center gap-1">
        {options.map((opt) => {
          const checked = opt.value === value
          return (
            <button
              key={String(opt.value)}
              type="button"
              role="radio"
              aria-checked={checked}
              data-testid={`doc-typography-${name}-${opt.value}`}
              onClick={() => onChange(opt.value)}
              className={`inline-flex h-6 flex-1 items-center justify-center gap-1 rounded-[var(--radius-control-sm)] px-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                checked ? 'bg-[var(--bg-surface)] text-[var(--ink)] shadow-xs' : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
              }`}
            >
              <span className={`truncate ${sampleClass?.(opt) ?? ''}`}>{opt.label ?? dt(opt.labelKey)}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

/**
 * #26 `Aa` popover — font family, text size and measure width, persisted in `weft-doc-typography:v1`
 * and applied only to the `.weft-doc` Build canvas. Also owns the `weft-zen-focus:v1` toggle.
 */
export function DocumentTypographyPopover({
  paragraphFocus,
  onParagraphFocusChange,
}: {
  paragraphFocus: boolean
  onParagraphFocusChange: (next: boolean) => void
}) {
  const dt = useDocsT()
  const [typo, setTypo] = useDocTypography()
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const patch = (next: Partial<DocTypography>) => setTypo({ ...typo, ...next, v: 1 })
  const metrics = DOC_SIZE_METRICS[typo.size]

  // Resolve labels once so the rows stay pure and the test ids stable.
  const familyRow: Group<DocFamily>[] = FAMILY_GROUP.map((g) => ({ ...g, label: dt(g.labelKey) }))
  const sizeRow: Group<DocSize>[] = SIZE_GROUP.map((g) => ({ ...g, label: dt(g.labelKey) }))
  const measureRow: Group<DocMeasure>[] = MEASURE_GROUP.map((g) => ({ ...g, label: dt(g.labelKey) }))

  return (
    <HeaderPopoverSurface
      open={open}
      onClose={() => setOpen(false)}
      triggerRef={triggerRef}
      role="dialog"
      width={300}
      height={300}
      ariaLabel={dt('typographyAppearance')}
      testId="doc-typography-popover"
      trigger={
        <HeaderIconBtn
          ref={triggerRef}
          testId="build-typography-trigger"
          label={dt('typographyAppearance')}
          onClick={() => setOpen((v) => !v)}
          pressed={open}
          aria-haspopup="dialog"
          aria-expanded={open}
        >
          <span className="text-[12px] font-semibold leading-none tracking-tight">Aa</span>
        </HeaderIconBtn>
      }
    >
      <div className="mb-1 px-1.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--ink-3)]">
        {dt('typographyAppearance')}
      </div>
      <div className={`${FONT_CLASS[typo.family]} space-y-1 px-0.5 py-1 text-[var(--ink)]`}>
        <div className="[&_span]:font-sans">
          <RadioRow
            name="family"
            label={dt('typographyFamily')}
            options={familyRow}
            value={typo.family}
            onChange={(family) => patch({ family })}
            sampleClass={(opt) => FONT_CLASS[opt.value]}
          />
        </div>
        <RadioRow name="size" label={dt('typographySize')} options={sizeRow} value={typo.size} onChange={(size) => patch({ size })} />
        <RadioRow
          name="measure"
          label={dt('typographyMeasure')}
          options={measureRow}
          value={typo.measure}
          onChange={(measure) => patch({ measure })}
        />
      </div>
      <div className="mx-1.5 mt-1 rounded-[8px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2 py-1.5">
        <div
          data-testid="doc-typography-sample"
          className={`${FONT_CLASS[typo.family]} text-[var(--ink-2)]`}
          style={{ fontSize: Math.max(11, metrics.px - 3), lineHeight: metrics.leading }}
        >
          {dt('typographyPreview')}
        </div>
      </div>
      <label className="mt-1.5 flex cursor-pointer items-center gap-2 rounded-[8px] px-1.5 py-1 text-[11px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)]">
        <input
          type="checkbox"
          data-testid="doc-typography-paragraph-focus"
          checked={paragraphFocus}
          onChange={(e) => onParagraphFocusChange(e.target.checked)}
          className="h-3 w-3 rounded-[3px] accent-[var(--signal)]"
        />
        <span className="flex-1">{dt('typographyParagraphFocus')}</span>
        {paragraphFocus && <Check className="h-3 w-3 text-[var(--ok)]" />}
      </label>
    </HeaderPopoverSurface>
  )
}
