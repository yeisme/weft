import { useState } from 'react'
import { Search } from 'lucide-react'
import { useGalleryT } from '../../i18n/m18GalleryCopy'
import { useUIStore } from '../../state/ui'
import { copyText } from './clipboard'
import { COLOR_FORMATS, formatColor, loadColorFormat, saveColorFormat, type ColorFormat } from './colorFormat'

const FORMAT_KEY: Record<ColorFormat, 'swatch.formatHex' | 'swatch.formatRgb' | 'swatch.formatOklch'> = {
  hex: 'swatch.formatHex',
  rgb: 'swatch.formatRgb',
  oklch: 'swatch.formatOklch',
}

interface ColorSwatchCopyProps {
  palette: string[]
  onFilterByColor?: (hex: string) => void
}

/**
 * Inspector swatches (#14): click a swatch to copy its value as HEX, RGB or OKLCH (persisted in
 * `weft-color-format:v1`); "Filter" narrows the library to the active colour.
 */
export function ColorSwatchCopy({ palette, onFilterByColor }: ColorSwatchCopyProps) {
  const g = useGalleryT()
  const pushToast = useUIStore((s) => s.pushToast)
  const [format, setFormat] = useState<ColorFormat>(() => loadColorFormat())
  const [activeHex, setActiveHex] = useState(palette[0] ?? '')
  const swatches = palette.slice(0, 6)
  const current = swatches.includes(activeHex) ? activeHex : (swatches[0] ?? '')
  const currentValue = current ? formatColor(current, format) : ''

  const copy = (hex: string) => {
    setActiveHex(hex)
    const value = formatColor(hex, format)
    copyText(value)
    pushToast({ tone: 'success', title: g('swatch.copied', { value }) })
  }

  if (swatches.length === 0) return null

  return (
    <div data-testid="inspector-color-swatches" className="mb-3 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <div role="group" aria-label={g('sheet.colours')} className="flex items-center gap-1.5">
          {swatches.map((hex) => {
            const active = hex === current
            return (
              <button
                key={hex}
                type="button"
                aria-pressed={active}
                aria-label={g('swatch.copyAria', { value: formatColor(hex, format) })}
                title={formatColor(hex, format)}
                onClick={() => copy(hex)}
                className={`flex h-11 w-11 cursor-pointer items-center justify-center rounded-full transition-transform duration-[var(--dur-micro)] ease-[var(--ease-spring)] hover:scale-110 active:scale-95 motion-reduce:transition-none md:h-6 md:w-6 ${
                  active ? 'ring-2 ring-[var(--signal)] ring-offset-1 ring-offset-[var(--bg-surface)]' : ''
                }`}
              >
                <span
                  className={`block h-6 w-6 rounded-full md:h-full md:w-full ${active ? '' : 'ring-1 ring-[var(--line-control)]/40'}`}
                  style={{ backgroundColor: hex }}
                />
              </button>
            )
          })}
        </div>

        <div
          role="group"
          aria-label={g('swatch.formatAria')}
          className="flex items-center rounded-full bg-[var(--bg-well)] p-0.5 md:p-0.5"
        >
          {COLOR_FORMATS.map((candidate) => (
            <button
              key={candidate}
              type="button"
              aria-pressed={format === candidate}
              onClick={() => {
                setFormat(candidate)
                saveColorFormat(candidate)
              }}
              className={`h-11 cursor-pointer rounded-full px-2 font-mono text-[9.5px] transition-colors md:h-5 md:px-1.5 ${
                format === candidate
                  ? 'bg-[var(--bg-surface)] font-semibold text-[var(--ink)] shadow-[var(--shadow-card)]'
                  : 'text-[var(--ink-3)] hover:text-[var(--ink)]'
              }`}
            >
              {g(FORMAT_KEY[candidate])}
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center justify-between gap-2">
        <span data-testid="inspector-color-value" className="truncate font-mono text-[10px] text-[var(--ink-3)]">
          {currentValue}
        </span>
        {current && onFilterByColor && (
          <button
            type="button"
            aria-label={g('swatch.filterAria')}
            title={g('swatch.filterAria')}
            onClick={() => onFilterByColor?.(current)}
            className="inline-flex h-11 shrink-0 cursor-pointer items-center gap-1 rounded-full px-3 text-[10px] font-medium text-[var(--signal)] transition-colors hover:bg-[var(--signal-bg)] md:h-6 md:px-2"
          >
            <Search className="h-3 w-3" />
            <span>{g('swatch.filter')}</span>
          </button>
        )}
      </div>
    </div>
  )
}
