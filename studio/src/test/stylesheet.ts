import { readFileSync } from 'node:fs'
import { expect } from 'vitest'

/** jsdom draws nothing, so a stylesheet is read instead. */
function rulesOf(stylesheet: string) {
  return [...readFileSync(stylesheet, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .flatMap(([, selectors, body]) => selectors.split(',').map((selector) => ({ selector: selector.trim(), body: body.trim() })))
}

/** Whether a rule of this selector reaches the element, focused or not. */
function reaches(el: Element, selector: string): boolean {
  try { return el.matches(selector.replace(/:focus-visible|:focus/g, '')) } catch { return false }
}

/** What the stylesheet says about this element, all of its rules for it in one line. */
export function styleOf(el: Element, stylesheet: string): string {
  return rulesOf(stylesheet).filter((rule) => !rule.selector.includes(':') && reaches(el, rule.selector)).map((rule) => rule.body).join(' ')
}

/**
 * Among the stylesheet's rules for keyboard focus one has to reach this element and draw a ring in the colour of focus, and
 * none of its rules for the element may take the outline away.
 */
export function expectFocusRing(el: Element, stylesheet: string): void {
  const rules = rulesOf(stylesheet)
  expect(rules.filter((rule) => rule.selector.includes(':focus-visible') && reaches(el, rule.selector)).map((rule) => rule.body).join(' '))
    .toMatch(/outline:\s*\d+px solid var\(--focus-ring\)/)
  expect(rules.filter((rule) => reaches(el, rule.selector) && /outline(-style|-width)?:\s*(none|0)\b/.test(rule.body)).map((rule) => rule.selector)).toEqual([])
}
