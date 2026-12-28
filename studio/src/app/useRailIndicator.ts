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
      marker.hidden = !target?.offsetWidth
      if (!target || marker.hidden) return
      // Lines may stand inside boxes of their own, so the way up to the container is added up.
      let along = axis === 'vertical' ? target.offsetHeight / 2 : target.offsetWidth / 2
      for (let el: HTMLElement | null = target; el && el !== container; el = el.offsetParent as HTMLElement | null) along += axis === 'vertical' ? el.offsetTop : el.offsetLeft
      marker.style.transform = axis === 'vertical' ? `translateY(${along}px) translateY(-50%)` : `translateX(${along}px) translateX(-50%)`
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
