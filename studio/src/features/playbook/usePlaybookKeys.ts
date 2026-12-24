import { useEffect, useRef } from 'react'
import type { DeskRoute } from './usePlaybookRoute'

function links() {
  return Array.from(document.querySelectorAll<HTMLAnchorElement>('a[data-pb-item]'))
}

export function usePlaybookKeys(
  route: DeskRoute,
  active: string,
  editing: boolean,
  onEdit: (slug: string) => void,
) {
  const previous = useRef('')
  useEffect(() => {
    if (editing) return
    if (active) {
      const sheet = document.getElementById('pb-sheet')
      sheet?.focus({ preventScroll: true })
      sheet?.scrollIntoView?.({ block: 'start' })
    } else if (previous.current && document.activeElement?.id !== 'pb-search') {
      links()
        .find((el) => el.dataset.pbItem === previous.current)
        ?.focus()
    }
    previous.current = active
  }, [active, editing])

  useEffect(() => {
    if (editing || route.drawer === 'taste' || route.drawer === 'inbox') return
    const handle = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing || e.defaultPrevented) return
      const target = e.target instanceof HTMLElement ? e.target : document.body
      if (
        target.closest('input,textarea,select,[contenteditable=true],[role=combobox]') ||
        document.querySelector('[role=dialog],[role=listbox],[data-popover-open=true]')
      )
        return
      if (target !== document.body && !target.closest('[data-testid=playbook-page]')) return
      const cards = links()
      const idx = cards.findIndex((el) => el === document.activeElement)
      const current = cards.findIndex((el) => el.dataset.pbItem === active)
      const focused = cards[idx]?.dataset.pbItem
      const stop = () => {
        e.preventDefault()
        e.stopPropagation()
      }
      if (e.key === '/') {
        stop()
        document.getElementById('pb-search')?.focus()
        return
      }
      if (e.key === 'Escape' && active) {
        stop()
        route.close()
        return
      }
      if (e.key === 'e' && (focused || active || cards.length)) {
        stop()
        onEdit(focused || active || cards[0].dataset.pbItem!)
        return
      }
      if (e.key === 'Enter' && active && target.id === 'pb-sheet') {
        const first = target.querySelector<HTMLElement>('.pb-text textarea,.pb-text [role=combobox]')
        if (!first) return
        stop()
        first.focus()
        return
      }
      if (e.key === 'Enter' && !active && !target.closest('button,a:not([data-pb-item])') && cards.length) {
        stop()
        route.open(focused || cards[0].dataset.pbItem!)
        return
      }
      if (target.closest('[role=tablist],[role=group]') && ['ArrowRight', 'ArrowLeft'].includes(e.key))
        return
      const move = ['j', 'ArrowDown', 'k', 'ArrowUp'].includes(e.key)
      const side = active && ['ArrowRight', 'ArrowLeft'].includes(e.key)
      if (!cards.length || (!move && !side)) return
      stop()
      const delta = ['j', 'ArrowDown', 'ArrowRight'].includes(e.key) ? 1 : -1
      const start = active ? current : idx
      const next =
        cards[
          start < 0 ? (delta === 1 ? 0 : cards.length - 1) : (start + delta + cards.length) % cards.length
        ]
      if (active) route.open(next.dataset.pbItem!)
      else next.focus()
    }
    window.addEventListener('keydown', handle, true)
    return () => window.removeEventListener('keydown', handle, true)
  }, [route, active, editing, onEdit])
}
