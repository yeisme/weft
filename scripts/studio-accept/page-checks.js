// Runs inside a Studio page and answers with JSON. Evaluate the file, then call weftCheck.layer() or weftCheck.page().
window.weftCheck = (() => {
  const name = (el) => {
    if (!el) return 'nothing'
    const id = el.closest('[data-testid]')?.getAttribute('data-testid')
    return `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''}${id ? ` in ${id}` : ''}`
  }
  const seen = (el) => {
    const box = el.getBoundingClientRect()
    if (box.width < 1 || box.height < 1) return null
    const style = getComputedStyle(el)
    return style.visibility === 'hidden' || Number(style.opacity) === 0 || el.closest('[inert],[aria-hidden="true"]') ? null : box
  }

  /** Every point of the Agent layer has to belong to it, whatever the page shows. With a dialog open, none of them may. */
  function layer({ step = 9, covered = false } = {}) {
    const root = document.querySelector('[data-testid="agent-layer"]')
    if (!root) return { layer: false }
    const sheet = root.querySelector('.agent-sheet') ?? root
    const box = sheet.getBoundingClientRect()
    // The corners are round, so points in them belong to the page.
    const r = Math.min(parseFloat(getComputedStyle(sheet).borderTopLeftRadius) || 0, box.height / 2)
    const inside = (x, y) => {
      const dx = Math.max(box.left + r - x, x - (box.right - r), 0)
      const dy = Math.max(box.top + r - y, y - (box.bottom - r), 0)
      return dx * dx + dy * dy <= (r - 1) * (r - 1)
    }
    let points = 0
    const foreign = new Map()
    for (let x = box.left + 2; x < box.right - 1; x += step) {
      for (let y = Math.max(box.top + 2, 1); y < Math.min(box.bottom - 1, innerHeight); y += step) {
        if (!inside(x, y)) continue
        points += 1
        const hit = document.elementFromPoint(x, y)
        // Menus of the box hang outside of it, but they are its own.
        const own = Boolean(hit && (root.contains(hit) || hit.closest('[data-testid^="agent-"][data-testid$="-menu"], [data-testid="model-menu"]')))
        if (own === covered) foreign.set(name(hit), (foreign.get(name(hit)) ?? 0) + 1)
      }
    }
    return { layer: true, view: root.dataset.view, box: [box.left, box.top, box.width, box.height].map(Math.round), points, foreign: Object.fromEntries(foreign) }
  }

  /** What no page may do: scroll sideways, hide a control's name, or make a finger miss it. */
  function page({ touch = innerWidth < 768 } = {}) {
    const out = { sideways: document.documentElement.scrollWidth - innerWidth, beyond: [], nameless: [], small: [], cut: [] }
    for (const el of document.querySelectorAll('button, a[href], input, select, textarea, [role="button"], [role="menuitem"], [role="tab"], [role="treeitem"]')) {
      const box = seen(el)
      if (!box) continue
      const label = el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent.trim() || el.getAttribute('placeholder') || (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent) || el.closest('label')?.textContent.trim() || (el.getAttribute('aria-labelledby') && document.getElementById(el.getAttribute('aria-labelledby'))?.textContent)
      if (!label && el.type !== 'hidden' && el.type !== 'file') out.nameless.push(name(el))
      // What lies under something else cannot be pressed by anybody.
      const middle = document.elementFromPoint(Math.min(Math.max(box.left + box.width / 2, 1), innerWidth - 1), Math.min(Math.max(box.top + box.height / 2, 1), innerHeight - 1))
      if (middle && !el.contains(middle) && !middle.contains(el)) continue
      const scrolls = el.closest('[style*="overflow"], .overflow-x-auto, .overflow-auto, .weft-seg-wide') ?? [...function* up(n) { while ((n = n.parentElement)) yield n }(el)].find((n) => /auto|scroll/.test(getComputedStyle(n).overflowX) && n.scrollWidth > n.clientWidth)
      if (!scrolls && box.top < innerHeight && box.bottom > 0 && (box.right > innerWidth + 1 || box.left < -1)) out.beyond.push(name(el))
      if (touch && box.top < innerHeight && box.bottom > 0 && !el.closest('p, li > a, .weft-prose, .research-points')) {
        // A control may be drawn smaller when the place that answers is large enough.
        const cx = box.left + box.width / 2, cy = box.top + box.height / 2
        const reach = (dx, dy) => { const hit = document.elementFromPoint(cx + dx, cy + dy); return Boolean(hit) && (el.contains(hit) || hit.contains(el) && hit.closest('button, a, label, [role]') === el.closest('button, a, label, [role]')) }
        if ((box.height < 40 && !(reach(0, 20) && reach(0, -20))) || (box.width < 40 && !(reach(20, 0) && reach(-20, 0)))) out.small.push(`${name(el)} ${Math.round(box.width)}×${Math.round(box.height)}`)
      }
    }
    for (const el of document.querySelectorAll('button, h1, h2, h3, h4, [role="tab"]')) {
      if (seen(el) && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX === 'hidden' && getComputedStyle(el).textOverflow !== 'ellipsis' && !el.querySelector('.truncate, [class*="line-clamp"]')) out.cut.push(name(el))
    }
    return Object.fromEntries(Object.entries(out).map(([key, value]) => [key, Array.isArray(value) ? [...new Set(value)] : value]))
  }
  /** Where the keyboard is: what it is called, whether it can be seen, and what marks it. */
  function focus() {
    const el = document.activeElement
    if (!el || el === document.body) return { on: 'nothing' }
    const box = el.getBoundingClientRect()
    // A field may leave the ring to the box around it, and a tile to the picture inside.
    const marks = [el, el.parentElement, el.parentElement?.parentElement, ...el.children].filter(Boolean).flatMap((node) => {
      const style = getComputedStyle(node)
      const ring = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 1 && !/, 0\)|transparent/.test(style.outlineColor)
      const drawn = /inset 0px 0px 0px 2px|0px 0px 0px 5px/.test(style.boxShadow.replace(/(rgba?\([^)]*\)|color\([^)]*\)|oklab\([^)]*\)) (0px 0px 0px \dpx)( inset)?/g, '$3 $2').trim()) ? ['drawn as a shadow'] : []
      return ring ? [`${style.outlineWidth} ${style.outlineColor}`] : drawn
    })
    const hit = document.elementFromPoint(Math.min(Math.max(box.left + Math.min(box.width / 2, 40), 1), innerWidth - 1), box.top + box.height / 2)
    const caret = el.matches('input:not([type="checkbox"]):not([type="radio"]):not([type="range"]), textarea, [contenteditable="true"]')
    return {
      on: name(el), says: (el.getAttribute('aria-label') || el.getAttribute('title') || el.placeholder || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 48),
      box: [box.left, box.top, box.width, box.height].map(Math.round), ring: marks[0] ?? (caret ? 'caret' : el.matches('[role="separator"]') ? 'its line' : null),
      inView: box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth && Boolean(hit && (el.contains(hit) || hit.contains(el) || el.parentElement?.contains(hit))),
    }
  }

  return { layer, page, focus }
})()
