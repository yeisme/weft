import type { SVGProps } from 'react'

export interface WeftIconProps extends SVGProps<SVGSVGElement> {
  size?: number
}

function BaseIcon({
  size = 16,
  className,
  children,
  ...rest
}: WeftIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      {...rest}
    >
      {children}
    </svg>
  )
}

/** Brand warp-and-weft interlaced monogram */
export function WeftMarkIcon(props: WeftIconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M3.5 6.5h13" />
      <path d="M3.5 13.5h13" />
      <path d="M6.5 3.5v4.2" />
      <path d="M6.5 10.8v5.7" />
      <path d="M13.5 3.5v7.2" />
      <path d="M13.5 13.8v2.7" />
      <rect x="6.5" y="6.5" width="7" height="7" rx="1" />
    </BaseIcon>
  )
}

/** Bidirectional ACP JSON-RPC protocol node bridge */
export function AcpNodeIcon(props: WeftIconProps) {
  return (
    <BaseIcon {...props}>
      <circle cx="5" cy="10" r="2.25" />
      <circle cx="15" cy="5.5" r="2" />
      <circle cx="15" cy="14.5" r="2" />
      <path d="M7.1 9.1 13.1 6.4" />
      <path d="M7.1 10.9 13.1 13.6" />
      <path d="M15 7.5v5" />
    </BaseIcon>
  )
}

/** Headless CLI terminal process runner */
export function HeadlessTermIcon(props: WeftIconProps) {
  return (
    <BaseIcon {...props}>
      <rect x="2.75" y="3.75" width="14.5" height="12.5" rx="2.25" />
      <path d="M6 8.25 8.5 10.5 6 12.75" />
      <path d="M10.5 12.75h3.5" />
      <path d="M13.25 7.25h1" />
    </BaseIcon>
  )
}

/** Event-driven automation engine bolt chain */
export function EngineBoltIcon(props: WeftIconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M11 2.75 5.25 10.75h4.5L9 17.25l5.75-8h-4.5L11 2.75Z" />
    </BaseIcon>
  )
}

/** Bilingual split-pane comparison mark */
export function BilingualSplitIcon(props: WeftIconProps) {
  return (
    <BaseIcon {...props}>
      <rect x="2.75" y="3.75" width="14.5" height="12.5" rx="2" />
      <path d="M10 3.75v12.5" />
      <path d="M5 7.75h3" />
      <path d="M6.5 6.5v5.25" />
      <path d="M5.25 10.25h2.5" />
      <path d="M12.25 12.25 13.75 7.5l1.5 4.75" />
      <path d="M12.75 10.75h2" />
    </BaseIcon>
  )
}

/** Portable .weftpack archive cube */
export function PackBoxIcon(props: WeftIconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M10 2.75 16.5 6.25v7.5L10 17.25 3.5 13.75v-7.5L10 2.75Z" />
      <path d="M3.5 6.25 10 9.75l6.5-3.5" />
      <path d="M10 9.75v7.5" />
      <path d="M6.75 4.5 13.25 8" />
    </BaseIcon>
  )
}

/** Right sidebar edge-dock & hover-peek toggle */
export function EdgeDockIcon(props: WeftIconProps) {
  return (
    <BaseIcon {...props}>
      <rect x="2.75" y="3.5" width="14.5" height="13" rx="2" />
      <path d="M12.5 3.5v13" />
      <path d="M9.5 7.75 7.25 10l2.25 2.25" />
    </BaseIcon>
  )
}

/** Four-palette paper & obsidian theme swatch grid */
export function ThemeSwatchIcon(props: WeftIconProps) {
  return (
    <BaseIcon {...props}>
      <rect x="3" y="3" width="5.75" height="5.75" rx="1.25" />
      <rect x="11.25" y="3" width="5.75" height="5.75" rx="1.25" />
      <rect x="3" y="11.25" width="5.75" height="5.75" rx="1.25" />
      <rect x="11.25" y="11.25" width="5.75" height="5.75" rx="1.25" />
    </BaseIcon>
  )
}
