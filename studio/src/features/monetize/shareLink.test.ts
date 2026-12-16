import { describe, expect, it } from 'vitest'
import { buildShareRecipientLink, rebaseShareRecipientLink } from './shareLink'

describe('buildShareRecipientLink', () => {
  it('creates HTTPS fragment links and replaces existing fragments', () => {
    expect(buildShareRecipientLink('https://example.test/share/#old', 'AB CD')).toBe('https://example.test/share/#c=AB%20CD')
  })
  it('allows localhost HTTP for local preview only', () => {
    expect(buildShareRecipientLink('http://localhost:5178/share', 'CODE')).toBe('http://localhost:5178/share#c=CODE')
  })
  it('rejects unsafe schemes and embedded credentials', () => {
    expect(buildShareRecipientLink('javascript:alert(1)', 'CODE')).toBe('')
    expect(buildShareRecipientLink('https://user:pass@example.test/share', 'CODE')).toBe('')
  })
  it('rebases an existing recipient link without exposing the code', () => {
    expect(rebaseShareRecipientLink('https://new.example/share', 'https://old.example/share#c=AB%20CD')).toBe('https://new.example/share#c=AB%20CD')
    expect(rebaseShareRecipientLink('invalid', 'https://old.example/share#c=AB%20CD')).toBe('')
  })
})
