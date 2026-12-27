import { useEffect, useRef } from 'react'
import type { DeskRoute } from './usePlaybookRoute'

const links = () => Array.from(document.querySelectorAll<HTMLAnchorElement>('a[data-pb-item]'))
const searchField = () => document.querySelector<HTMLInputElement>('[data-testid="pb-search-input"]')

/** `slugs` are the cards of the list in their order: an open card goes to its neighbours, the list from line to line. */
export function usePlaybookKeys(route: DeskRoute, slugs: readonly string[], active: string, editing: boolean, onEdit: (slug: string) => void) {
  const previous = useRef('')
  useEffect(() => {
    if (editing) return
    if (active) {
      const sheet = document.getElementById('pb-sheet')
      sheet?.focus({ preventScroll: true })
      sheet?.scrollIntoView?.({ block: 'start' })
    } else if (previous.current && document.activeElement !== searchField()) {
      links()
        .find((el) => el.dataset.pbItem === previous.current)
        ?.focus()
    }
    previous.current = active
  }, [active, editing])

  useEffect(() => {
    if (editing) return
    const handle = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing || e.defaultPrevented) return
      const target = e.target instanceof HTMLElement ? e.target : document.body
      if (
        target.closest('input,textarea,select,[contenteditable=true],[role=combobox]') ||
        document.querySelector('[role=dialog],[role=listbox],[role=menu],[data-popover-open=true]')
      )
        return
      if (target !== document.body && target.id !== 'content' && !target.closest('[data-testid=playbook-page]')) return
      const cards = links()
      const at = cards.findIndex((el) => el === document.activeElement)
      const focused = cards[at]?.dataset.pbItem
      const stop = () => {
        e.preventDefault()
        e.stopPropagation()
      }
      if (e.key === '/') {
        const field = searchField()
        if (!field) return
        stop()
        field.focus()
        return
      }
      if (e.key === 'Escape' && active) {
        stop()
        route.close()
        return
      }
      if (e.key === 'e' && (focused || active || slugs.length)) {
        stop()
        onEdit(focused || active || slugs[0])
        return
      }
      if (e.key === 'Enter' && active && target.id === 'pb-sheet') {
        const first = target.querySelector<HTMLElement>('.pb-text textarea,.pb-text [role=combobox]')
        if (!first) return
        stop()
        first.focus()
        return
      }
      if (e.key === 'Enter' && !active && !target.closest('button,a:not([data-pb-item])') && slugs.length) {
        stop()
        route.open(focused || slugs[0])
        return
      }
      if (target.closest('[role=tablist],[role=group]') && ['ArrowRight', 'ArrowLeft'].includes(e.key)) return
      const move = ['j', 'ArrowDown', 'k', 'ArrowUp'].includes(e.key)
      const side = active && ['ArrowRight', 'ArrowLeft'].includes(e.key)
      if (!slugs.length || (active ? !side && !['j', 'k'].includes(e.key) : !move)) return
      stop()
      const delta = ['j', 'ArrowDown', 'ArrowRight'].includes(e.key) ? 1 : -1
      const start = active ? slugs.indexOf(active) : at
      const next = start < 0 ? (delta === 1 ? 0 : slugs.length - 1) : (start + delta + slugs.length) % slugs.length
      if (active) route.open(slugs[next])
      else cards[next]?.focus()
    }
    window.addEventListener('keydown', handle, true)
    return () => window.removeEventListener('keydown', handle, true)
  }, [route, slugs, active, editing, onEdit])
}
