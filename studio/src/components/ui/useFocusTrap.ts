import { useEffect, type RefObject } from 'react'
import { useModalLayer } from './useModalLayer'

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'textarea:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')

const INPUT_SELECTOR = 'input:not([disabled]), textarea:not([disabled]), select:not([disabled])'

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.getAttribute('aria-hidden') !== 'true' && !el.hasAttribute('disabled'),
  )
}

/** `opener` had the focus before anything in the sheet took it by itself, and gets it back. */
export function useFocusTrap(active: boolean, containerRef: RefObject<HTMLElement | null>, opener?: Element | null): void {
  useModalLayer(containerRef, active)
  useEffect(() => {
    if (!active) return
    const previousFocus = (opener ?? document.activeElement) as HTMLElement | null
    const container = containerRef.current
    if (container) {
      const activeInside = container.contains(document.activeElement)
      if (!activeInside) {
        // What is marked to be used first, then a field, then whatever can be pressed.
        const first = container.querySelector<HTMLElement>('[autofocus]') ?? container.querySelector<HTMLElement>(INPUT_SELECTOR)
        // The sheet itself rather than the button that closes it, so that nobody begins at the way out.
        const target = first ?? (container.hasAttribute('tabindex') ? container : (getFocusableElements(container)[0] ?? container))
        target.focus?.()
      }
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || !containerRef.current) return
      const focusables = getFocusableElements(containerRef.current)
      if (focusables.length === 0) {
        event.preventDefault()
        return
      }
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      const current = document.activeElement as HTMLElement | null
      if (event.shiftKey) {
        if (!current || current === first || !containerRef.current.contains(current)) {
          event.preventDefault()
          last.focus()
        }
      } else if (!current || current === last || !containerRef.current.contains(current)) {
        event.preventDefault()
        first.focus()
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      previousFocus?.focus?.()
    }
  }, [active, containerRef, opener])
}
