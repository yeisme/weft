import { describe, expect, it } from 'vitest'
import type { DesignLintIssueDTO } from '../../api/endpoints/v3Interop'
import { fixFor, nearestToken } from './lintFixes'

const issue = (rule_id: string, evidence?: Record<string, unknown>) => ({ issue_id: 'i', rule_id, severity: 'warn', category: 'layout', channel: 'deterministic', locator: 'style', message: '', evidence }) as DesignLintIssueDTO
const page = (css: string, body = '', head = '') => `<!doctype html><html><head>${head}<style>${css}</style></head><body>${body}</body></html>`

describe('mending a finding in the source', () => {
  it('adds the viewport to the head, once', () => {
    const fix = fixFor(issue('a11y.missing_viewport'), page('body{margin:0}'))
    expect(fix?.html).toContain('<meta name="viewport" content="width=device-width, initial-scale=1">\n</head>')
    expect(fix?.changes).toEqual([{ from: '', to: '<meta name="viewport" content="width=device-width, initial-scale=1">' }])
    expect(fixFor(issue('a11y.missing_viewport'), '<p>no head</p>')).toBeNull()
  })

  it('raises every size below 12px and leaves the rest and the words of the page alone', () => {
    const fix = fixFor(issue('typography.tiny_body_text'), page('.a{font-size:11px}.b{font-size: 9.5px}.c{font-size:14px}.d{font-size:11px}', '<p style="font-size:10px">font-size:8px</p>'))
    expect(fix?.html).toContain('.a{font-size:12px}.b{font-size: 12px}.c{font-size:14px}.d{font-size:12px}')
    expect(fix?.html).toContain('<p style="font-size:12px">font-size:8px</p>')
    expect(fix?.changes.map((c) => c.from)).toEqual(['font-size:11px', 'font-size: 9.5px', 'font-size:10px'])
  })

  it('gives a font something to fall back on, also inside an attribute', () => {
    const fix = fixFor(issue('typography.font_fallback'), page('h1{font-family:"Iowan Old Style"}p{font-family:Inter, sans-serif}i{font-family:var(--ds-font-body)}', `<b style="font-family: 'Inter'" class="x">x</b>`))
    expect(fix?.html).toContain('h1{font-family:"Iowan Old Style", system-ui, sans-serif}p{font-family:Inter, sans-serif}i{font-family:var(--ds-font-body)}')
    expect(fix?.html).toContain(`<b style="font-family: 'Inter', system-ui, sans-serif" class="x">`)
  })

  it('takes a whole declaration away where the check shows only the beginning of it', () => {
    const fix = fixFor(issue('antislop.purple_glow', { match: 'linear-gradient(135deg, #7c3aed' }), page('.hero{color:red;background: linear-gradient(135deg, #7c3aed, #db2777);padding:4px}'))
    expect(fix?.html).toContain('.hero{color:red;background: var(--ds-surface);padding:4px}')
    expect(fixFor(issue('antislop.purple_glow', { match: 'box-shadow: 0 0 40px #7c3aed' }), page('.a{box-shadow: 0 0 40px #7c3aed}'))?.html).toContain('.a{box-shadow: none}')
  })

  it('brings strange colours to the nearest of the design system, but not where the page names its own', () => {
    const colors = { ink: '#141413', accent: '#A8482A', ok: '#16794B', primary_fg: '#B91C1C' }
    const html = `<!-- weft-tweaks: [{"default":"#B91C1C"}] -->${page(':root{--x:#B91C1C}.a{color:#b91c1c}.b{color:#A8482A}.c{color:#111}')}`
    const fix = fixFor(issue('brand.off_palette_hex', { off_palette_hex: ['#B91C1C', '#111111'] }), html, colors)
    expect(fix?.html).toContain(':root{--x:#B91C1C}.a{color:var(--ds-accent)}.b{color:#A8482A}.c{color:var(--ds-ink)}')
    expect(fix?.html).toContain('"default":"#B91C1C"')
    expect(fixFor(issue('brand.off_palette_hex', { off_palette_hex: ['#B91C1C'] }), html)).toBeNull()
  })

  it('takes an emoji out of a button and a break from before a comma', () => {
    expect(fixFor(issue('antislop.emoji_chrome', { emoji: '🚀' }), page('', '<button>🚀 开始</button><p>🚀 留着</p>'))?.html).toContain('<button>开始</button><p>🚀 留着</p>')
    expect(fixFor(issue('typography.cjk_orphan_punctuation'), page('', '<p>早上<br>，晚上</p>'))?.html).toContain('<p>早上，晚上</p>')
  })

  it('has nothing for what takes judgement, and nothing when nothing would change', () => {
    expect(fixFor(issue('states.missing_empty_error'), page(''))).toBeNull()
    expect(fixFor(issue('typography.tiny_body_text'), page('p{font-size:13px}'))).toBeNull()
    expect(fixFor(issue('typography.tiny_body_text'), undefined)).toBeNull()
  })

  it('knows the nearest colour and does not take a text colour of a button for one', () => {
    expect(nearestToken('#FFFFFF', { bg: '#FBF9F5', primary_fg: '#FFFFFF' })).toBe('var(--ds-bg)')
    expect(nearestToken('nonsense', { bg: '#FFFFFF' })).toBeNull()
  })
})
