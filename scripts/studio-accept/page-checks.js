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
    // Tools that wait for the pointer are not there yet.
    return !el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || el.closest('[inert],[aria-hidden="true"]') ? null : box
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
      // Words in a text, the days of a chart (the finger glides over them) and the cards of a canvas (as large as the zoom makes them) are left out.
      if (touch && box.top < innerHeight && box.bottom > 0 && !el.closest('p, li > a, .weft-prose, .research-points, .weft-days-plot, [data-node-kind]')) {
        // A control may be drawn smaller when the place that answers is large enough.
        const cx = box.left + box.width / 2, cy = box.top + box.height / 2
        const reach = (dx, dy) => { const hit = document.elementFromPoint(cx + dx, cy + dy); return Boolean(hit) && (el.contains(hit) || hit.contains(el) && hit.closest('button, a, label, [role]') === el.closest('button, a, label, [role]')) }
        // How far it answers from its middle, to both sides together: a name may stand in the upper half of a line that answers as a whole.
        const span = (dx, dy) => [1, -1].reduce((sum, way) => { let n = 0; while (n < 40 && reach(dx * way * (n + 4), dy * way * (n + 4))) n += 4; return sum + n }, 0)
        if ((box.height < 40 && span(0, 1) < 40) || (box.width < 40 && span(1, 0) < 40)) out.small.push(`${name(el)} ${Math.round(box.width)}×${Math.round(box.height)}`)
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

  const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  const seenColors = new Map()
  /** Any colour CSS can write, as red, green, blue and opacity between 0 and 1. */
  function rgba(color) {
    if (!seenColors.has(color)) {
      pen.canvas.width = pen.canvas.height = 1
      pen.fillStyle = color
      pen.fillRect(0, 0, 1, 1)
      seenColors.set(color, [...pen.getImageData(0, 0, 1, 1).data].map((v) => v / 255))
    }
    return seenColors.get(color)
  }
  const over = (top, ground) => [0, 1, 2].map((i) => top[i] * top[3] + ground[i] * (1 - top[3])).concat(1)
  const light = (c) => [0, 1, 2].map((i) => (c[i] <= 0.03928 ? c[i] / 12.92 : ((c[i] + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0)
  const ratio = (a, b) => { const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05) }

  /** Words that are too faint for what lies behind them. Words on a picture cannot be judged this way and are left out. */
  function contrast() {
    const faint = new Map()
    let words = 0
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (walk.nextNode()) {
      const el = walk.currentNode.parentElement
      if (!walk.currentNode.textContent.trim() || !el || /^(SCRIPT|STYLE|NOSCRIPT|OPTION)$/.test(el.tagName)) continue
      const box = seen(el)
      if (!box || box.top >= innerHeight || box.bottom <= 0 || el.closest(':disabled, [aria-disabled="true"]')) continue
      const x = Math.min(Math.max(box.left + Math.min(box.width / 2, 30), 1), innerWidth - 1), y = Math.min(Math.max(box.top + box.height / 2, 1), innerHeight - 1)
      const stack = document.elementsFromPoint(x, y)
      const at = stack.findIndex((node) => node === el || el.contains(node))
      if (at < 0) continue
      const layers = []
      let pictured = false, dim = 1
      for (let node = el; node; node = node.parentElement) dim *= Number(getComputedStyle(node).opacity)
      for (const node of stack.slice(at)) {
        const style = getComputedStyle(node)
        if (/^(IMG|VIDEO|CANVAS|IFRAME)$/.test(node.tagName) || style.backgroundImage !== 'none') { pictured = true; break }
        const c = rgba(style.backgroundColor)
        if (c[3] > 0) layers.push(c)
        if (c[3] > 0.995) break
      }
      if (pictured) continue
      words += 1
      const ground = layers.reverse().reduce((below, c) => over(c, below), rgba(getComputedStyle(document.documentElement).backgroundColor).slice(0, 3).concat(1))
      const style = getComputedStyle(el)
      const ink = rgba(style.color).slice()
      ink[3] *= dim
      const size = parseFloat(style.fontSize), large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700)
      const got = ratio(over(ink, ground), ground)
      if (got < (large ? 3 : 4.5) - 0.02) {
        const key = `${got.toFixed(2)} ${name(el)}`
        if (!faint.has(key)) faint.set(key, walk.currentNode.textContent.trim().slice(0, 24))
      }
    }
    return { words, faint: Object.fromEntries([...faint].sort((a, b) => parseFloat(a[0]) - parseFloat(b[0])).slice(0, 12)) }
  }

  return { layer, page, focus, contrast }
})()
