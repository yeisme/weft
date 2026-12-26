import { options, type Ref, type VNode } from 'preact'

/**
 * Two things React does and Preact leaves out. Import this once, before anything is drawn.
 *
 * `autoFocus`: a field that opens in place (a new name, a tag, a search inside a menu) is meant to be typed into at once. Preact
 * only writes the attribute, and browsers heed that once per page.
 *
 * `tabIndex` on parts of a drawing: Preact writes the name as it is, but in SVG only `tabindex` counts, so nobody could get
 * there with the keyboard.
 */
const reached = new WeakSet<Element>()
const DRAWN = /^(?:a|circle|ellipse|g|image|line|path|polygon|polyline|rect|svg|text|use)$/
const before = options.vnode

options.vnode = (vnode: VNode) => {
  const props = vnode.props as { autoFocus?: boolean; tabIndex?: number; tabindex?: number }
  if (typeof vnode.type === 'string') {
    if (props.autoFocus) vnode.ref = focusing(vnode.ref as Ref<Element> | undefined)
    if (props.tabIndex !== undefined && DRAWN.test(vnode.type)) {
      props.tabindex = props.tabIndex
      delete props.tabIndex
    }
  }
  before?.(vnode)
}

function focusing(given: Ref<Element> | undefined) {
  return (el: Element | null) => {
    if (el instanceof HTMLElement && !reached.has(el)) {
      reached.add(el)
      el.focus()
    }
    if (typeof given === 'function') given(el)
    else if (given) given.current = el
  }
}
