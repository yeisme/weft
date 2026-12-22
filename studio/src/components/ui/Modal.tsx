import { useLayoutEffect, useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { useI18n } from '../../i18n'
import { useFocusTrap } from './useFocusTrap'

interface ModalProps {
  open: boolean
  onClose: () => void
  title: ReactNode
  subtitle?: ReactNode
  widthClass?: string
  children: ReactNode
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  widthClass = 'max-w-lg',
  children,
}: ModalProps) {
  const { locale } = useI18n()
  const titleId = useId()
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const onCloseRef = useRef(onClose)
  useLayoutEffect(() => {
    onCloseRef.current = onClose
  })

  useFocusTrap(open, dialogRef)

  useLayoutEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open])

  if (!open) return null

  const modalNode = (
    <div
      className="weft-backdrop-enter fixed inset-0 z-[75] flex items-center justify-center bg-black/35 p-4 backdrop-blur-[6px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`weft-glass-float at-float weft-modal-enter w-full ${widthClass} overflow-hidden rounded-[var(--radius-overlay,18px)] border border-[var(--line-strong)] outline-none`}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--line)] bg-[var(--bg-surface)]/55 px-5 py-3.5">
          <div className="min-w-0">
            <h2 id={titleId} className="at-title text-sm tracking-tight">
              {title}
            </h2>
            {subtitle && <p className="mt-0.5 text-xs text-[var(--ink-2)]">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={locale === 'zh-CN' ? '关闭弹窗' : 'Close modal'}
            className="flex h-11 w-11 md:h-7 md:w-7 shrink-0 items-center justify-center rounded-full text-[var(--ink-3)] transition-transform duration-[var(--dur-micro)] ease-[var(--ease-spring)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] active:scale-[0.96] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="max-h-[88dvh] md:max-h-[80vh] overflow-x-hidden overflow-y-auto p-5">
          {children}
        </div>
      </div>
    </div>
  )

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode
}
