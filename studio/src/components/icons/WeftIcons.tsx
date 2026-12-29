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
