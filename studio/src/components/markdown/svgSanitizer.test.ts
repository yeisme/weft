import { describe, expect, it } from 'vitest'
import { svgDisplayCap } from './svgExport'
import { sanitizeSvg } from './svgSanitizer'

const NS = 'xmlns="http://www.w3.org/2000/svg"'
const svg = (inner: string, attrs = 'viewBox="0 0 100 100"') => `<svg ${NS} ${attrs}>${inner}</svg>`

function ok(source: string, idPrefix = '') {
  const result = sanitizeSvg(source, { idPrefix })
  if (!result.ok) throw new Error(`expected a sanitized SVG, got reject:${result.reason}`)
  return result
}

/** What the browser would build from the string we hand to `innerHTML`. */
function reparse(markup: string): Element {
  const doc = new DOMParser().parseFromString(`<!doctype html><div id="host">${markup}</div>`, 'text/html')
  return doc.getElementById('host') as Element
}

function assertInert(markup: string) {
  const host = reparse(markup)
  expect(host.querySelector('script, foreignObject, foreignobject, iframe, object, embed, style, animate, set, a, image')).toBeNull()
  for (const el of Array.from(host.querySelectorAll('*'))) {
    for (const attr of Array.from(el.attributes)) {
      expect(attr.name.toLowerCase().startsWith('on'), `${el.tagName} carries ${attr.name}`).toBe(false)
      expect(attr.value.replace(/\s+/g, '').toLowerCase()).not.toMatch(/javascript:|vbscript:|data:/)
    }
  }
}

describe('sanitizeSvg · what survives', () => {
  it('keeps ordinary geometry, gradients and text, and always emits the xmlns', () => {
    const out = ok(
      `<svg viewBox="0 0 200 100"><defs><linearGradient id="g"><stop offset="0" stop-color="#f00"/><stop offset="1" stop-color="#00f"/></linearGradient></defs>` +
        `<rect x="10" y="10" width="80" height="40" rx="6" fill="url(#g)" stroke="currentColor" stroke-width="2"/>` +
        `<circle cx="150" cy="50" r="20"/><path d="M0 0 L10 10"/><text x="10" y="90" font-size="12">Hello &amp; 你好</text></svg>`,
    )
    expect(out.removed).toBe(0)
    expect(out.svg).toContain(`<svg xmlns="http://www.w3.org/2000/svg"`)
    expect(out.svg).toContain('role="img"')
    expect(out.svg).toContain('<linearGradient id="g">')
    expect(out.svg).toContain('<rect')
    expect(out.svg).toContain('Hello &amp; 你好')
  })

  it('accepts markup without an xmlns (the common LLM slip) and derives a viewBox from width/height', () => {
    const out = ok('<svg width="120" height="60"><rect width="120" height="60"/></svg>')
    expect(out.svg).toContain('viewBox="0 0 120 60"')
    expect(out.svg).toContain(`xmlns="${'http://www.w3.org/2000/svg'}"`)
  })

  it('repairs a bare ampersand and an undeclared xlink prefix on a retry instead of failing', () => {
    const out = ok('<svg viewBox="0 0 10 10"><defs><g id="a"><rect width="5" height="5"/></g></defs><text>R&D</text><use xlink:href="#a"/></svg>')
    expect(out.svg).toContain('R&amp;D')
    expect(out.svg).toContain('<use href="#a">')
  })

  it('keeps harmless inline style declarations and CSS variables, drops layout ones', () => {
    const out = ok(svg('<rect width="5" height="5" style="fill:var(--signal);stroke:#222;position:fixed;top:0;z-index:99999;width:100vw"/>'))
    expect(out.svg).toContain('style="fill:var(--signal);stroke:#222"')
    expect(out.svg).not.toMatch(/position|z-index|100vw/)
    expect(out.removed).toBe(4) // position, top, z-index, width
  })
})

describe('sanitizeSvg · XSS vectors named in the brief', () => {
  it('strips <script>', () => {
    const out = ok(svg('<script>alert(1)</script><rect width="5" height="5"/>'))
    expect(out.svg).not.toMatch(/script|alert/i)
    expect(out.svg).toContain('<rect')
    expect(out.removed).toBe(1)
  })

  it('strips <foreignObject> together with the HTML inside it', () => {
    const out = ok(svg('<foreignObject width="50" height="50"><body xmlns="http://www.w3.org/1999/xhtml" onload="alert(1)"><img src="x" onerror="alert(2)"/></body></foreignObject><circle r="3"/>'))
    expect(out.svg).not.toMatch(/foreignObject|body|onload|onerror|<img/i)
    expect(out.svg).toContain('<circle')
  })

  it('strips on* handlers from the root and from children', () => {
    const out = ok(`<svg ${NS} viewBox="0 0 9 9" onload="alert(1)"><rect width="1" height="1" onclick="alert(2)" onmouseover="alert(3)" ONFOCUS="alert(4)"/></svg>`)
    expect(out.svg).not.toMatch(/on(?:load|click|mouseover|focus)|alert/i)
    expect(out.removed).toBe(4)
  })

  it('strips <iframe>, <object>, <embed>, <image>, <a> and <style> with their subtrees', () => {
    const out = ok(
      svg(
        '<iframe src="https://evil.test"/><object data="x"/><embed src="x"/><image href="https://evil.test/p.png"/>' +
          '<a href="https://evil.test"><text>link</text></a><style>*{display:none}</style><rect width="2" height="2"/>',
      ),
    )
    expect(out.svg).not.toMatch(/iframe|object|embed|image|<a[ >]|<style|evil\.test|display:none/i)
    expect(out.svg).toContain('<rect')
    expect(out.removed).toBe(6)
  })

  it('strips SMIL animation (<animate*>, <set>) that could rewrite href/on* at runtime', () => {
    const out = ok(
      svg(
        '<rect width="4" height="4"><animate attributeName="href" values="javascript:alert(1)"/><set attributeName="onclick" to="alert(1)"/><animateTransform attributeName="transform" type="rotate" to="9"/></rect>',
      ),
    )
    expect(out.svg).not.toMatch(/animate|<set|javascript|alert/i)
    expect(out.removed).toBe(3)
  })

  it('rejects external and script references on <use> but keeps an in-document one (namespaced)', () => {
    const out = ok(
      svg(
        '<defs><g id="shape"><rect width="3" height="3"/></g></defs>' +
          '<use href="#shape"/><use href="https://evil.test/x.svg#shape"/><use xlink:href="javascript:alert(1)" xmlns:xlink="http://www.w3.org/1999/xlink"/><use href="data:text/html,&lt;script&gt;alert(1)&lt;/script&gt;"/>',
      ),
      'p1-',
    )
    expect(out.svg).toContain('<use href="#p1-shape">')
    expect(out.svg).toContain('id="p1-shape"')
    expect(out.svg).not.toMatch(/evil|javascript|data:|alert/i)
    expect(out.removed).toBe(3)
  })

  it('drops javascript:/vbscript:/data:text/html wherever they appear in attributes or CSS', () => {
    const out = ok(
      svg(
        '<rect width="1" height="1" fill="url(javascript:alert(1))"/>' +
          '<rect width="1" height="1" style="fill:url(javascript:alert(1))"/>' +
          '<rect width="1" height="1" style="stroke: url( &quot;vbscript:msgbox(1)&quot; )"/>' +
          '<rect width="1" height="1" filter="url(data:text/html;base64,PHNjcmlwdD4=)"/>' +
          '<rect width="1" height="1" fill="  JaVa&#x09;ScRiPt:alert(1)"/>' +
          '<rect width="1" height="1" style="background:url(http://evil.test/t.gif);fill:red"/>',
      ),
    )
    expect(out.svg).not.toMatch(/javascript|vbscript|data:|evil|alert|msgbox|background/i)
    expect(out.svg).toContain('style="fill:red"')
    expect(out.removed).toBe(6)
  })

  it('defeats entity-encoded and whitespace-split schemes, because it works on the decoded DOM', () => {
    const out = ok(svg('<use href="&#106;avascript:alert(1)"/><use href="jav&#x0A;ascript:alert(1)"/><rect width="1" height="1" fill="&#x6A;avascript:1"/>'))
    expect(out.svg).not.toMatch(/javascript|alert|jav/i)
  })

  it('never lets an SVG cover the app (no class, no position / z-index / size in style, no overflow)', () => {
    const out = ok(`<svg ${NS} viewBox="0 0 9 9" class="fixed inset-0 z-[9999]" style="position:fixed;inset:0;width:100vw;height:100vh;z-index:2147483647" overflow="visible"><rect class="fixed" width="1" height="1"/></svg>`)
    expect(out.svg).not.toMatch(/class=|position|inset|100vw|z-index|overflow/)
  })

  it('escapes text so character data can never become markup', () => {
    const out = ok(svg('<text>&lt;img src=x onerror=alert(1)&gt;</text><title>&lt;/title&gt;&lt;script&gt;1&lt;/script&gt;</title>'))
    expect(out.svg).toContain('&lt;img src=x onerror=alert(1)&gt;')
    expect(out.svg).not.toContain('<img')
    assertInert(out.svg)
  })

  it('stays inert when the output is re-parsed as HTML (no mutation XSS through innerHTML)', () => {
    const hostile = svg(
      '<script>1</script><foreignObject><div onclick="1"/></foreignObject><g onload="1"><text x="1" y="1" title="&quot;&gt;&lt;img src=x onerror=alert(1)&gt;">t</text></g>' +
        '<rect width="1" height="1" aria-label="&quot; onmouseover=&quot;alert(1)"/><use href="#a" xlink:href="javascript:1" xmlns:xlink="http://www.w3.org/1999/xlink"/>',
    )
    const out = ok(hostile)
    assertInert(out.svg)
    const host = reparse(out.svg)
    expect(host.querySelectorAll('svg').length).toBe(1)
    expect(host.querySelector('rect')?.getAttribute('aria-label')).toBe('" onmouseover="alert(1)')
  })
})

describe('sanitizeSvg · identity, limits and fallbacks', () => {
  it('prefixes ids and every reference to them so two diagrams never share #grad', () => {
    const src = svg('<defs><linearGradient id="grad"/><clipPath id="c"><rect width="1" height="1"/></clipPath></defs><rect fill="url(#grad)" clip-path="url(&quot;#c&quot;)" style="stroke:url(#grad)" width="2" height="2"/>')
    const a = ok(src, 'wsvg1-')
    const b = ok(src, 'wsvg2-')
    expect(a.svg).toContain('id="wsvg1-grad"')
    expect(a.svg).toContain('fill="url(#wsvg1-grad)"')
    expect(a.svg).toContain('clip-path="url(#wsvg1-c)"')
    expect(a.svg).toContain('style="stroke:url(#wsvg1-grad)"')
    expect(b.svg).toContain('id="wsvg2-grad"')
    expect(b.svg).not.toContain('wsvg1-')
  })

  it('keeps ids untouched with an empty prefix (the standalone download / vault copy)', () => {
    expect(ok(svg('<rect id="r" fill="url(#r)" width="1" height="1"/>')).svg).toContain('id="r"')
  })

  it('rejects DOCTYPE/ENTITY, empty, oversized, non-SVG and malformed input with a reason', () => {
    expect(sanitizeSvg('')).toEqual({ ok: false, reason: 'empty' })
    expect(sanitizeSvg('   \n ')).toEqual({ ok: false, reason: 'empty' })
    expect(sanitizeSvg(`<!DOCTYPE svg [<!ENTITY x "boom">]><svg ${NS}><text>&x;</text></svg>`)).toEqual({ ok: false, reason: 'doctype' })
    expect(sanitizeSvg(`<svg ${NS}><text>${'a'.repeat(310_000)}</text></svg>`)).toEqual({ ok: false, reason: 'too-large' })
    expect(sanitizeSvg('<div>not a picture</div>')).toEqual({ ok: false, reason: 'not-svg' })
    expect(sanitizeSvg('<svg viewBox="0 0 1 1"><rect')).toEqual({ ok: false, reason: 'parse' })
    expect(sanitizeSvg('<svg viewBox="0 0 1 1"><rect></svg>')).toEqual({ ok: false, reason: 'parse' })
  })

  it('bounds complexity: element count and <use> fan-out', () => {
    const many = svg('<rect width="1" height="1"/>'.repeat(3_100))
    expect(sanitizeSvg(many)).toEqual({ ok: false, reason: 'too-complex' })
    const uses = ok(svg(`<defs><g id="a"/></defs>${'<use href="#a"/>'.repeat(60)}`))
    expect((uses.svg.match(/<use /g) ?? []).length).toBe(48)
    expect(uses.removed).toBe(12)
  })

  it('drops pathologically deep nesting instead of recursing without bound', () => {
    const deep = svg('<g>'.repeat(80) + '<rect width="1" height="1"/>' + '</g>'.repeat(80))
    const out = ok(deep)
    expect((out.svg.match(/<g>/g) ?? []).length).toBeLessThanOrEqual(48)
    expect(out.removed).toBeGreaterThan(0)
  })
})

describe('svgDisplayCap · how far a viewBox-only drawing may be stretched', () => {
  const root = (attrs: string) => `<svg ${NS} ${attrs}><rect width="1" height="1"/></svg>`

  it('allows 2× the coordinate system, never below 120px', () => {
    expect(svgDisplayCap(root('viewBox="0 0 200 100"'))).toBe(400)
    expect(svgDisplayCap(root('viewBox="0 0 24 24"'))).toBe(120)
    expect(svgDisplayCap(root('viewBox="0 0 1200 800"'))).toBe(2400)
  })

  it('reads comma-separated, signed, decimal and exponent viewBoxes', () => {
    expect(svgDisplayCap(root('viewBox="-10,-10,80.5,90"'))).toBe(161)
    expect(svgDisplayCap(root('viewBox=" 0 0 1e2 50 "'))).toBe(200)
  })

  it('leaves drawings with an explicit width — and ones without a usable viewBox — alone', () => {
    expect(svgDisplayCap(root('viewBox="0 0 200 100" width="320"'))).toBeNull()
    expect(svgDisplayCap(root('width="320" height="200"'))).toBeNull()
    expect(svgDisplayCap(root('viewBox="0 0 0 0"'))).toBeNull()
    expect(svgDisplayCap(root('viewBox="nope"'))).toBeNull()
    expect(svgDisplayCap('<div viewBox="0 0 10 10"></div>')).toBeNull()
  })

  it('is not fooled by hyphenated attributes that merely end in "width", nor by nested elements', () => {
    expect(svgDisplayCap(root('viewBox="0 0 200 100" stroke-width="2"'))).toBe(400)
    expect(svgDisplayCap(`<svg ${NS} viewBox="0 0 200 100"><svg width="5" viewBox="0 0 1 1"/></svg>`)).toBe(400)
  })

  it('works on what the sanitizer actually emits', () => {
    const out = ok(`<svg viewBox="0 0 240 90"><circle r="2"/></svg>`)
    expect(svgDisplayCap(out.svg)).toBe(480)
    const sized = ok(`<svg width="64" height="64" viewBox="0 0 40 30"><circle r="2"/></svg>`)
    expect(svgDisplayCap(sized.svg)).toBeNull()
  })
})
