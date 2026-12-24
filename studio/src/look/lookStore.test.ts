import { afterEach, describe, expect, it } from 'vitest'
import { wantsNextLook } from './lookStore'

describe('next look address', () => {
  afterEach(() => sessionStorage.clear())

  it('holds next for the library window, turns off explicitly, and stays off elsewhere', () => {
    expect(wantsNextLook('/library', '?look=next')).toBe(true)
    expect(wantsNextLook('/library', '')).toBe(true)
    expect(wantsNextLook('/settings', '')).toBe(false)
    expect(wantsNextLook('/library', '?look=off')).toBe(false)
    expect(wantsNextLook('/library', '')).toBe(false)
  })

  it('lasts only as long as the address asks when storage is unavailable', () => {
    const original = window.sessionStorage
    Object.defineProperty(window, 'sessionStorage', { configurable: true, get: () => { throw new Error('blocked') } })
    try {
      expect(wantsNextLook('/library', '?look=next')).toBe(true)
      expect(wantsNextLook('/library', '')).toBe(false)
    } finally {
      Object.defineProperty(window, 'sessionStorage', { configurable: true, value: original })
    }
  })
})
