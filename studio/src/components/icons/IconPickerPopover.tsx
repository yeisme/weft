import { useEffect, useRef, useState } from 'react'
import { Check } from 'lucide-react'
import { useI18n } from '../../i18n'
import {
  ACCENT_PALETTES,
  CREATIVE_ICON_ENTRIES,
  CreativeIconBadge,
  type AccentPalette,
  type CreativeIconName,
  type IconBadgeSize,
} from './CreativeIcon'

interface IconPickerPopoverProps {
  icon: CreativeIconName | string
  accent?: AccentPalette | string
  showAccentPicker?: boolean
  size?: IconBadgeSize
  disabled?: boolean
  align?: 'left' | 'right'
  ariaLabel?: string
  dataTestId?: string
  onChange: (next: { icon: CreativeIconName; accent: AccentPalette }) => void
}

export function IconPickerPopover({
  icon,
  accent = 'amber',
  showAccentPicker = true,
  size = 'md',
  disabled = false,
  align = 'left',
  ariaLabel,
  dataTestId = 'icon-picker-trigger',
  onChange,
}: IconPickerPopoverProps) {
  const { locale } = useI18n()
  const isZh = locale === 'zh-CN'
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  const currentIcon = (icon || 'clapperboard') as CreativeIconName
  const currentAccent = (accent || 'amber') as AccentPalette

  useEffect(() => {
    if (!open) return
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(false)
      }
    }
    window.addEventListener('mousedown', onMouseDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={ariaLabel ?? (isZh ? '选择图标与主题色' : 'Pick icon and accent color')}
        data-testid={dataTestId}
        onClick={() => setOpen((v) => !v)}
        className="group inline-flex items-center justify-center rounded-2xl transition-transform hover:scale-[1.04] active:scale-95 disabled:pointer-events-none disabled:opacity-50 cursor-pointer"
      >
        <CreativeIconBadge
          icon={currentIcon}
          accent={currentAccent}
          size={size}
          className="ring-1 ring-transparent transition-all group-hover:ring-[var(--border-strong)]"
        />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={isZh ? '图标与配色选择器' : 'Icon and accent palette picker'}
          data-testid="icon-picker-popover"
          className={`weft-glass weft-float absolute top-full z-50 mt-2 w-[312px] rounded-2xl p-3.5 ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          {showAccentPicker && (
            <div className="mb-3 space-y-2">
              <div className="text-[11px] font-medium text-[var(--text-secondary)]">
                {isZh ? '暗房强调色' : 'Accent Palette'}
              </div>
              <div className="flex items-center justify-between gap-1.5">
                {ACCENT_PALETTES.map((pal) => {
                  const selected = pal.id === currentAccent
                  return (
                    <button
                      key={pal.id}
                      type="button"
                      data-testid={`accent-swatch-${pal.id}`}
                      title={isZh ? pal.labelZh : pal.labelEn}
                      aria-label={isZh ? pal.labelZh : pal.labelEn}
                      aria-pressed={selected}
                      onClick={() => onChange({ icon: currentIcon, accent: pal.id })}
                      className={`flex h-7 w-7 items-center justify-center rounded-full transition-transform hover:scale-110 cursor-pointer ${
                        selected ? 'ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg-panel)]' : ''
                      }`}
                      style={{ backgroundColor: pal.swatchHex }}
                    >
                      {selected && (
                        <Check
                          className={`h-3.5 w-3.5 ${
                            pal.id === 'ivory' ? 'text-[#090a0c]' : 'text-[#090a0c]'
                          }`}
                          strokeWidth={2.5}
                        />
                      )}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-secondary)]">
              <span>{isZh ? '影视与创作图标' : 'Creative & Film Icons'}</span>
              <span className="font-mono text-[10px] text-[var(--text-muted)]">
                {CREATIVE_ICON_ENTRIES.length}
              </span>
            </div>
            <div className="grid max-h-56 grid-cols-6 gap-1.5 overflow-y-auto pr-0.5">
              {CREATIVE_ICON_ENTRIES.map((entry) => {
                const IconComp = entry.component
                const selected = entry.name === currentIcon
                return (
                  <button
                    key={entry.name}
                    type="button"
                    data-testid={`icon-option-${entry.name}`}
                    title={isZh ? entry.labelZh : entry.labelEn}
                    aria-label={isZh ? entry.labelZh : entry.labelEn}
                    aria-pressed={selected}
                    onClick={() => {
                      onChange({ icon: entry.name, accent: currentAccent })
                      setOpen(false)
                    }}
                    className={`flex h-10 w-full items-center justify-center rounded-xl transition-all cursor-pointer ${
                      selected
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
                        : 'bg-[var(--bg-well)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <IconComp className="h-4 w-4" strokeWidth={1.9} />
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
