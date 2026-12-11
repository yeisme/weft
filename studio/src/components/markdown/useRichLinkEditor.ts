import { useCallback, useEffect, useState, type RefObject } from 'react'

export interface RichLinkState {
  anchor: HTMLAnchorElement
  mode: 'view' | 'edit'
}

/** The `<a>` containing `node`, if any. */
export const anchorOf = (node: Node | null): HTMLAnchorElement | null =>
  ((node?.nodeType === 3 ? node.parentElement : (node as Element | null))?.closest?.('a') as HTMLAnchorElement | null) ?? null

/**
 * Link editing for the rich surface. The caret inside a link raises the "Edit link" popover (`view`);
 * ⌘+Click or the pencil switches it to `edit`. Applying a new target patches the live `<a href>` and
 * asks the block to re-serialise — the block never turns into raw Markdown for this.
 */
export function useRichLinkEditor(surfaceRef: RefObject<HTMLElement | null>, sync: () => void, initialLinkIndex?: number) {
  const [link, setLink] = useState<RichLinkState | null>(null)

  // ⌘+Click on a link of the rendered block opens its editor as soon as the surface mounts.
  useEffect(() => {
    const target = initialLinkIndex === undefined ? undefined : surfaceRef.current?.querySelectorAll('a')[initialLinkIndex]
    if (target) setLink({ anchor: target as HTMLAnchorElement, mode: 'edit' })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only for the very first surface
  }, [])

  // The caret inside a link raises the popover; leaving it dismisses it (unless it is being edited).
  useEffect(() => {
    const onSelectionChange = () => {
      const el = surfaceRef.current
      const sel = el?.ownerDocument.getSelection()
      if (!el || !sel || !sel.isCollapsed || !el.contains(sel.anchorNode)) return
      const a = anchorOf(sel.anchorNode)
      setLink((prev) => (a && el.contains(a) ? (prev?.anchor === a ? prev : { anchor: a, mode: 'view' }) : prev?.mode === 'edit' ? prev : null))
    }
    document.addEventListener('selectionchange', onSelectionChange)
    return () => document.removeEventListener('selectionchange', onSelectionChange)
  }, [surfaceRef])

  const closeLink = useCallback(() => setLink(null), [])

  const focusSurface = (anchor?: Node) => {
    const el = surfaceRef.current
    const sel = el?.ownerDocument.getSelection()
    el?.focus({ preventScroll: true })
    if (!anchor || !sel) return
    const range = document.createRange()
    range.selectNodeContents(anchor)
    range.collapse(false)
    sel.removeAllRanges()
    sel.addRange(range)
  }

  const applyHref = (href: string) => {
    if (!link) return
    link.anchor.setAttribute('href', href)
    sync()
    setLink({ anchor: link.anchor, mode: 'view' })
    focusSurface(link.anchor)
  }

  const unlink = () => {
    if (!link) return
    const text = document.createTextNode(link.anchor.textContent ?? '')
    link.anchor.replaceWith(text)
    sync()
    setLink(null)
    focusSurface(text)
  }

  return { link, setLink, closeLink, applyHref, unlink }
}
