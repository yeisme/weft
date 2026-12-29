import { useLayoutEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { useI18n } from '../../i18n'
import { Tooltip } from './Tooltip'
import { useFocusTrap } from './useFocusTrap'
import { isTopModal, takeModalEscape } from './useModalLayer'

interface ModalProps {
  open: boolean
  onClose: () => void
  title: ReactNode
  subtitle?: ReactNode
  widthClass?: string
  /** A short question with its own layout: the title is only read out, and there is no close button beside the answers. */
  question?: boolean
  /** The sheet belongs to its content from edge to edge: the title is only read out, and it hangs from the top, so a list in it can grow without moving. */
  bare?: boolean
  children: ReactNode
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  widthClass = 'max-w-lg',
  question = false,
  bare = false,
  children,
}: ModalProps) {
  const { locale } = useI18n()
  const closeLabel = locale === 'zh-CN' ? '关闭弹窗' : 'Close modal'
  const titleId = useId()
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const onCloseRef = useRef(onClose)
  useLayoutEffect(() => {
    onCloseRef.current = onClose
  })

  // Asked while it is drawn: once it stands there, a field in it may have taken the focus already.
  const [was, setWas] = useState(false)
  const [opener, setOpener] = useState<Element | null>(null)
  if (open !== was) {
    setWas(open)
    if (open) setOpener(document.activeElement)
  }
  useFocusTrap(open, dialogRef, opener)

  useLayoutEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (takeModalEscape(e, dialogRef.current)) onCloseRef.current()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open])

  if (!open) return null

  const modalNode = (
    <div
      className={`weft-backdrop-enter fixed inset-0 z-[var(--z-modal)] flex justify-center bg-[var(--scrim)] ${bare ? 'items-start p-2 pt-[max(0.5rem,11dvh)]' : 'items-center p-4'}`}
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
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || e.defaultPrevented || e.nativeEvent.isComposing || e.keyCode === 229 || !isTopModal(dialogRef.current)) return
          // It closes this one, and nothing behind it hears of the key.
          e.preventDefault()
          e.stopPropagation()
          onClose()
        }}
        className={`weft-glass-float weft-modal-enter flex max-h-[calc(100dvh-2rem)] w-full flex-col ${widthClass} overflow-hidden rounded-[var(--radius-overlay,18px)] outline-none`}
      >
        {question || bare ? <h2 id={titleId} className="sr-only">{title}</h2> : <div className="flex shrink-0 items-start justify-between gap-3 px-5 pt-4 pb-1">
          <div className="min-w-0 pt-0.5 wrap-anywhere">
            <h2 id={titleId} className="text-[length:var(--text-title)] leading-6 font-semibold tracking-[-0.01em] text-[var(--ink)]">
              {title}
            </h2>
            {subtitle && <p className="text-[13px] leading-5 text-[var(--ink-2)]">{subtitle}</p>}
          </div>
          <Tooltip label={closeLabel} keys={['Esc']}>
            <button
              type="button"
              onClick={onClose}
              aria-label={closeLabel}
              className="weft-icon-btn -mr-1.5 shrink-0 max-md:-mr-2.5 max-md:min-h-11 max-md:min-w-11"
              data-size="sm"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
        </div>}
        {bare ? children : (
          <div className={`min-h-0 max-h-[88dvh] overflow-x-hidden overflow-y-auto px-5 pb-5 md:max-h-[80vh] ${question ? 'pt-6' : 'pt-3'}`}>
            {children}
          </div>
        )}
      </div>
    </div>
  )

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode
}
