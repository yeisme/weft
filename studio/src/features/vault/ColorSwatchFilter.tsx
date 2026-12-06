import { useEffect, useRef, useState } from 'react'
import { Palette, X } from 'lucide-react'
import { useI18n } from '../../i18n'

export const DARKROOM_SWATCHES = [
  { hex: '#181A1F', name: 'Obsidian' },
  { hex: '#C9A68B', name: 'Warm Skin' },
  { hex: '#B55D47', name: 'Terracotta' },
  { hex: '#D4A351', name: 'Ochre' },
  { hex: '#4C6B53', name: 'Moss' },
  { hex: '#2E6F78', name: 'Teal' },
  { hex: '#4A6582', name: 'Slate Blue' },
  { hex: '#3A3D6B', name: 'Indigo' },
  { hex: '#9E343B', name: 'Crimson' },
  { hex: '#E8E2D6', name: 'Ivory' },
] as const

interface ColorSwatchFilterProps {
  value?: string
  onChange: (hex: string | undefined) => void
}

export function ColorSwatchFilter({ value, onChange }: ColorSwatchFilterProps) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    window.addEventListener('mousedown', onMouseDown)
    return () => window.removeEventListener('mousedown', onMouseDown)
  }, [open])

  const normalized = value?.toUpperCase()

  return (
    <div ref={containerRef} className="relative flex items-center gap-1">
      <button
        type="button"
        data-testid="color-swatch-trigger"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs transition-colors cursor-pointer ${
          normalized
            ? 'border-[var(--info-border)] bg-[var(--info-bg)] text-[var(--text-primary)]'
            : 'border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
        }`}
      >
        {normalized ? (
          <span
            className="h-3 w-3 rounded-sm border border-black/30"
            style={{ backgroundColor: normalized }}
          />
        ) : (
          <Palette className="h-3.5 w-3.5 text-[var(--text-muted)]" />
        )}
        <span className={normalized ? 'font-mono text-[11px]' : ''}>
          {normalized || t('vault.colorFilter')}
        </span>
      </button>

      {normalized && (
        <button
          type="button"
          aria-label={t('vault.colorClear')}
          data-testid="color-swatch-clear"
          onClick={() => onChange(undefined)}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <X className="h-3 w-3" />
        </button>
      )}

      {open && (
        <div
          data-testid="color-swatch-popover"
          className="weft-float absolute right-0 top-full z-30 mt-1.5 w-60 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-panel)] p-3 text-xs"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {t('vault.colorFilter')}
            </span>
            {normalized && (
              <button
                type="button"
                onClick={() => {
                  onChange(undefined)
                  setOpen(false)
                }}
                className="text-[10px] text-[var(--info)] hover:underline cursor-pointer"
              >
                {t('library.reset')}
              </button>
            )}
          </div>

          <div className="grid grid-cols-5 gap-1.5">
            {DARKROOM_SWATCHES.map((swatch) => {
              const active = normalized === swatch.hex
              return (
                <button
                  key={swatch.hex}
                  type="button"
                  title={`${swatch.name} (${swatch.hex})`}
                  aria-label={`Filter color ${swatch.hex}`}
                  data-testid={`swatch-${swatch.hex}`}
                  onClick={() => {
                    onChange(active ? undefined : swatch.hex)
                    setOpen(false)
                  }}
                  className={`group flex h-8 w-full items-center justify-center rounded-md border transition-transform hover:scale-105 cursor-pointer ${
                    active
                      ? 'border-[var(--text-primary)] ring-2 ring-[var(--info)]'
                      : 'border-black/30'
                  }`}
                  style={{ backgroundColor: swatch.hex }}
                />
              )
            })}
          </div>

          <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2.5">
            <label
              htmlFor="vault-custom-hex"
              className="text-[11px] text-[var(--text-secondary)]"
            >
              {t('vault.colorCustom')}
            </label>
            <div className="flex items-center gap-1.5">
              <input
                id="vault-custom-hex"
                type="color"
                aria-label={t('vault.colorCustom')}
                value={normalized || '#4A6582'}
                onChange={(e) => onChange(e.target.value.toUpperCase())}
                className="h-6 w-8 cursor-pointer rounded border border-[var(--border-strong)] bg-transparent p-0"
              />
              <span className="font-mono text-[10px] text-[var(--text-muted)]">
                {normalized || '#------'}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
