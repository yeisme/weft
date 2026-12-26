import { options, type Ref, type VNode } from 'preact'

/**
 * A field that opens in place (a new name, a tag, a search inside a menu) is meant to be typed into at once. React focuses
 * what carries `autoFocus` when it appears. Preact only writes the attribute, and browsers heed that once per page, so this
 * brings the behaviour back. Import it once, before anything is drawn.
 */
const reached = new WeakSet<Element>()
const before = options.vnode

options.vnode = (vnode: VNode) => {
  const props = vnode.props as { autoFocus?: boolean }
  if (typeof vnode.type === 'string' && props.autoFocus) {
    const given = vnode.ref as Ref<Element> | undefined
    vnode.ref = (el: Element | null) => {
      if (el instanceof HTMLElement && !reached.has(el)) {
        reached.add(el)
        el.focus()
      }
      if (typeof given === 'function') given(el)
      else if (given) given.current = el
    }
  }
  before?.(vnode)
}
