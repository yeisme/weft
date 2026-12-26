import { readFileSync } from 'node:fs'
import { expect } from 'vitest'

/**
 * jsdom draws nothing, so the stylesheet is read instead: among its rules for keyboard focus one has to reach this element and
 * draw a ring in the colour of focus, and none of its rules for the element may take the outline away.
 */
export function expectFocusRing(el: Element, stylesheet: string): void {
  const rules = [...readFileSync(stylesheet, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .flatMap(([, selectors, body]) => selectors.split(',').map((selector) => ({ selector: selector.trim(), body })))
  const reaches = (selector: string) => {
    try { return el.matches(selector.replace(/:focus-visible|:focus/g, '')) } catch { return false }
  }
  expect(rules.filter((rule) => rule.selector.includes(':focus-visible') && reaches(rule.selector)).map((rule) => rule.body).join(' '))
    .toMatch(/outline:\s*\d+px solid var\(--focus-ring\)/)
  expect(rules.filter((rule) => reaches(rule.selector) && /outline(-style|-width)?:\s*(none|0)\b/.test(rule.body)).map((rule) => rule.selector)).toEqual([])
}
