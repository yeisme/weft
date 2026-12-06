import { createElement } from 'react'
import {
  resolveAccentPalette,
  resolveCreativeIcon,
  type AccentPalette,
  type CreativeIconName,
} from './creativeIconRegistry'

export {
  ACCENT_PALETTES,
  CREATIVE_ICON_ENTRIES,
  getCategoryIconSpec,
  getDramaStageIconSpec,
  resolveAccentPalette,
  resolveCreativeIcon,
  type AccentPalette,
  type CreativeIconName,
} from './creativeIconRegistry'

interface CreativeIconProps {
  name?: CreativeIconName | string
  className?: string
  strokeWidth?: number
}

export function CreativeIcon({
  name,
  className = 'h-4 w-4',
  strokeWidth = 1.9,
}: CreativeIconProps) {
  return createElement(resolveCreativeIcon(name), {
    className,
    strokeWidth,
    'aria-hidden': true,
  })
}

export type IconBadgeSize = 'xs' | 'sm' | 'md' | 'lg'

const BADGE_BOX_CLASSES: Record<IconBadgeSize, string> = {
  xs: 'h-6 w-6 rounded-lg',
  sm: 'h-8 w-8 rounded-xl',
  md: 'h-10 w-10 rounded-2xl',
  lg: 'h-12 w-12 rounded-2xl',
}

const BADGE_ICON_CLASSES: Record<IconBadgeSize, string> = {
  xs: 'h-3.5 w-3.5',
  sm: 'h-4 w-4',
  md: 'h-5 w-5',
  lg: 'h-6 w-6',
}

interface CreativeIconBadgeProps {
  icon?: CreativeIconName | string
  accent?: AccentPalette | string
  size?: IconBadgeSize
  className?: string
  title?: string
}

export function CreativeIconBadge({
  icon = 'sparkles',
  accent = 'amber',
  size = 'sm',
  className = '',
  title,
}: CreativeIconBadgeProps) {
  const palette = resolveAccentPalette(accent)

  return (
    <span
      title={title}
      data-icon-name={icon}
      data-accent={palette.id}
      className={`inline-flex shrink-0 items-center justify-center transition-colors ${BADGE_BOX_CLASSES[size]} ${className}`}
      style={{
        backgroundColor: palette.bgVar,
        color: palette.fgVar,
      }}
    >
      {createElement(resolveCreativeIcon(icon), {
        className: BADGE_ICON_CLASSES[size],
        strokeWidth: 1.9,
        'aria-hidden': true,
      })}
    </span>
  )
}
