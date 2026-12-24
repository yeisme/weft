import { renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { useComposerClearance } from './useComposerClearance'

afterEach(() => document.documentElement.style.removeProperty('--composer-clear'))

describe('useComposerClearance', () => {
  it('adds chip room to the composer clearance and removes it when hidden', () => {
    const box = document.createElement('div')
    Object.defineProperty(box, 'offsetHeight', { configurable: true, value: 80 })
    const ref = { current: box as HTMLElement }
    const { rerender } = renderHook(({ chips, shown }) => useComposerClearance(ref, chips, shown), { initialProps: { chips: false, shown: true } })
    expect(document.documentElement.style.getPropertyValue('--composer-clear')).toBe('105px')
    rerender({ chips: true, shown: true })
    expect(document.documentElement.style.getPropertyValue('--composer-clear')).toBe('138px')
    rerender({ chips: true, shown: false })
    expect(document.documentElement.style.getPropertyValue('--composer-clear')).toBe('')
  })
})
