import type { ReactNode } from 'react'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'

export interface PageFrameProps {
  testId?: string
  kicker?: ReactNode
  title?: ReactNode
  subtitle?: ReactNode
  leading?: ReactNode
  actions?: ReactNode
  toolbar?: ReactNode
  children: ReactNode
  noPadding?: boolean
  scrollBody?: boolean
  bottomClearance?: boolean
  /** Single slim 42px inline header bar (title + toolbar + actions, no subtitle bloat) for canvas-first workspaces. */
  compact?: boolean
  /** Drop the hairline under the header when the toolbar already ends in one of its own (an underlined tab strip). */
  rule?: boolean
  /** Omit the inner page header completely when TopQueryBar and canvas controls own the chrome. */
  hideHeader?: boolean
}

export function PageFrame({
  testId,
  kicker,
  title,
  subtitle,
  leading,
  actions,
  toolbar,
  children,
  noPadding = false,
  scrollBody = true,
  bottomClearance = true,
  compact = false,
  rule = true,
  hideHeader = false,
}: PageFrameProps) {
  const hasMiniPlayer = useAudioPlayerStore((s) => Boolean(s.currentTrack()) && !s.sheetOpen)
  const clearanceClass = hasMiniPlayer ? 'pb-40' : 'pb-24'

  const scrollClass = scrollBody
    ? 'min-h-0 flex-1 overflow-y-auto'
    : 'flex min-h-0 flex-1 flex-col overflow-hidden'

  const paddingClass = noPadding
    ? bottomClearance
      ? clearanceClass
      : ''
    : compact
      ? `px-4 pt-3 ${bottomClearance ? clearanceClass : 'pb-4'}`
      : `px-4 sm:px-6 pt-3 ${bottomClearance ? clearanceClass : 'pb-5'}`

  return (
    <div
      data-testid={testId}
      className="weft-canvas flex h-full min-h-0 flex-col bg-[var(--bg-canvas)] text-[var(--ink)]"
    >
      {!hideHeader &&
        (compact ? (
          <header
            data-testid={testId ? `${testId}-header` : 'page-frame-header'}
            className="flex min-h-[42px] shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b border-[var(--line)] px-4 py-1.5"
          >
            <div className="flex min-w-0 items-center gap-2">
              {leading && <div className="flex shrink-0 items-center">{leading}</div>}
              {title && (
                <h1 className="at-title truncate text-[14px] leading-tight tracking-tight">
                  {title}
                </h1>
              )}
            </div>
            {toolbar && (
              <div
                data-testid={testId ? `${testId}-toolbar` : 'page-frame-toolbar'}
                className="flex min-w-0 flex-1 flex-wrap items-center gap-2"
              >
                {toolbar}
              </div>
            )}
            {actions && (
              <div className="flex max-w-full shrink-0 flex-wrap items-center gap-1.5">{actions}</div>
            )}
          </header>
        ) : (
          <div className="shrink-0">
            <header className="flex flex-wrap items-center justify-between gap-2.5 px-4 sm:px-6 pt-3 pb-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                {leading && <div className="flex shrink-0 items-center">{leading}</div>}
                <div className="min-w-0">
                  {kicker && <div className="mb-1 at-kicker">{kicker}</div>}
                  {title && (
                    <h1 className="at-section min-w-0 max-w-full break-words leading-snug">
                      {title}
                    </h1>
                  )}
                  {subtitle && (
                    <p className="at-standfirst mt-0.5 truncate">
                      {subtitle}
                    </p>
                  )}
                </div>
              </div>
              {actions && (
                <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>
              )}
            </header>

            {toolbar && (
              <div
                data-testid={testId ? `${testId}-toolbar` : 'page-frame-toolbar'}
                className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 pb-2.5"
              >
                {toolbar}
              </div>
            )}
            {rule && <div className="at-rule mx-4 mt-1 mb-2 sm:mx-6" aria-hidden="true" />}
          </div>
        ))}

      <div
        data-testid={testId ? `${testId}-body` : 'page-frame-body'}
        className={`${scrollClass} ${paddingClass}`.trim()}
      >
        {children}
      </div>
    </div>
  )
}
