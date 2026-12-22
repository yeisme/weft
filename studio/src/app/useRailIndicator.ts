import { useLayoutEffect, useRef } from 'react'

/** The marker lives inside its positioned scroll container. Offsets stay in
 * content coordinates even while the drawer or pressed target is transformed. */
export function useRailIndicator(axis: 'vertical' | 'horizontal', mountKey: string | boolean) {
  const ref = useRef<HTMLSpanElement>(null)

  useLayoutEffect(() => {
    const marker = ref.current
    const container = marker?.parentElement
    if (!marker || !container) return

    marker.hidden = true
    const measure = () => {
      const target = container.querySelector<HTMLElement>('[aria-current="page"]')
      // 2x2 pinned space tiles render their own active card treatment; never draw a floating side bar on them.
      const suppressOnTile = axis === 'vertical' && Boolean(target?.classList.contains('weft-rail-tile'))
      marker.hidden = !target?.offsetWidth || suppressOnTile
      if (!target || marker.hidden) return
      marker.style.transform = axis === 'vertical'
        ? `translate(${target.offsetLeft + 3}px, ${target.offsetTop + target.offsetHeight / 2}px) translateY(-50%)`
        : `translateX(${target.offsetLeft + target.offsetWidth / 2}px) translateX(-50%)`
    }

    // A group above the selection can resize without resizing the nav itself.
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    const watchGroups = () => {
      resize?.disconnect()
      resize?.observe(container)
      for (const child of container.children) {
        if (child === marker) continue
        resize?.observe(child)
        for (const nested of child.children) resize?.observe(nested)
      }
    }
    const mutations = new MutationObserver((records) => {
      if (records.some((record) => record.type === 'childList' && record.target === container)) {
        watchGroups()
      }
      measure()
    })
    mutations.observe(container, {
      subtree: true, childList: true, attributeFilter: ['aria-current'],
    })
    watchGroups()
    measure()
    if (!resize) window.addEventListener('resize', measure)
    return () => {
      mutations.disconnect()
      resize?.disconnect()
      if (!resize) window.removeEventListener('resize', measure)
    }
  }, [axis, mountKey])

  return ref
}
