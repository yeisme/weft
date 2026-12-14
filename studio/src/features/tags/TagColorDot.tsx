import { useState } from 'react'
import { useM18SpacesT } from '../../i18n/m18SpacesCopy'
import { TagPalettePicker } from './TagPalettePicker'

export interface TagColorDotProps {
  tagKey: string
  color?: string
  onChangeColor: (hex: string) => Promise<void>
}

/** Small swatch dot + compact palette popover, used on tag gallery cards. */
export function TagColorDot({ tagKey, color, onChangeColor }: TagColorDotProps) {
  const spt = useM18SpacesT()
  const [open, setOpen] = useState(false)

  return (
    <div className="relative mr-1 flex shrink-0 items-center">
      <button
        type="button"
        data-testid={`tag-card-palette-trigger-${tagKey}`}
        title={spt('tagColorLabel')}
        aria-label={spt('tagColorLabel')}
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation()
          setOpen((prev) => !prev)
        }}
        className="h-3.5 w-3.5 rounded-full border border-[var(--line-strong)] cursor-pointer max-md:min-h-11 max-md:min-w-11"
        style={{ backgroundColor: color || 'transparent' }}
      />
      {open && (
        <div className="weft-card absolute bottom-full right-0 z-20 mb-1 rounded-[10px] p-1.5">
          <TagPalettePicker
            value={color}
            compact
            testIdPrefix={`tag-palette-card-${tagKey}`}
            onChange={(hex) => {
              setOpen(false)
              void onChangeColor(hex)
            }}
          />
        </div>
      )}
    </div>
  )
}
