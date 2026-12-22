import { describe, expect, it } from 'vitest'
import { dropRepeatedTitle, htmlToPreviewText } from './cardText'

describe('htmlToPreviewText', () => {
  it('reads a page the way a visitor would', () => {
    expect(
      htmlToPreviewText(
        '<!doctype html><title>Storyboard</title><style>h1{color:red}</style><main><h1>Platform 9</h1><p>Panel 1 of 3 &amp; more</p><button>Next panel</button></main><script>alert(1)</script>',
      ),
    ).toBe('Platform 9 · Panel 1 of 3 & more · Next panel')
  })

  it('survives an excerpt that was cut in the middle of a tag or a script', () => {
    expect(htmlToPreviewText('<main><h1>Platform 9</h1><button cla')).toBe('Platform 9')
    expect(htmlToPreviewText('<h1>Dial</h1><script>const a = 1')).toBe('Dial')
  })

  it('leaves plain prose alone, including comparison signs', () => {
    expect(htmlToPreviewText('  Contrast must be > 4.5 and < 21.  ')).toBe('Contrast must be > 4.5 and < 21.')
  })

  it('returns nothing when there is only markup', () => {
    expect(htmlToPreviewText('<!doctype html><title>Empty</title><div></div>')).toBe('')
  })
})

describe('dropRepeatedTitle', () => {
  it('drops a leading heading that repeats the card title', () => {
    expect(dropRepeatedTitle('# Warm paper field notes\n\nA quiet system.', 'Warm paper field notes')).toBe('A quiet system.')
  })

  it('keeps other headings, and keeps the heading when it is the whole note', () => {
    expect(dropRepeatedTitle('# Another start\n\nText', 'Warm paper')).toBe('# Another start\n\nText')
    expect(dropRepeatedTitle('# Warm paper', 'Warm paper')).toBe('# Warm paper')
  })
})
