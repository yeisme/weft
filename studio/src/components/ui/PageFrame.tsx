import type { ReactNode } from 'react'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'

export interface PageFrameProps {
  testId?: string
  title: ReactNode
  subtitle?: ReactNode
  leading?: ReactNode
  actions?: ReactNode
  toolbar?: ReactNode
  children: ReactNode
  noPadding?: boolean
  scrollBody?: boolean
  bottomClearance?: boolean
}

export function PageFrame({
  testId,
  title,
  subtitle,
  leading,
  actions,
  toolbar,
  children,
  noPadding = false,
  scrollBody = true,
  bottomClearance = true,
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
    : `px-4 sm:px-6 pt-4 ${bottomClearance ? clearanceClass : 'pb-6'}`

  return (
    <div
      data-testid={testId}
      className="flex h-full min-h-0 flex-col bg-[var(--bg-canvas)] text-[var(--ink)]"
    >
      <div className="shrink-0 border-b border-[var(--line)]">
        <header className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 pt-4 pb-3">
          <div className="flex min-w-0 items-center gap-2.5">
            {leading && <div className="flex shrink-0 items-center">{leading}</div>}
            <div className="min-w-0">
              <h1 className="truncate text-[16px] font-semibold leading-snug tracking-tight text-[var(--ink)]">
                {title}
              </h1>
              {subtitle && (
                <p className="mt-0.5 truncate text-xs leading-relaxed text-[var(--ink-2)]">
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
            className="flex flex-wrap items-center justify-between gap-2.5 px-4 sm:px-6 pb-3"
          >
            {toolbar}
          </div>
        )}
      </div>

      <div
        data-testid={testId ? `${testId}-body` : 'page-frame-body'}
        className={`${scrollClass} ${paddingClass}`.trim()}
      >
        {children}
      </div>
    </div>
  )
}
