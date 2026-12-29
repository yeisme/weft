import { expect, it } from 'vitest'
import { hasPageHeading } from './pageHeading'

it('matches only the opening title with optional properties, whitespace, emphasis and closing marks', () => {
  expect(hasPageHeading('---\r\nstatus: ready\r\n---\r\n\r\n# **纸   面** ##\r\n正文', '纸 面')).toBe(true)
  expect(hasPageHeading('# C#', 'C#')).toBe(true)
  expect(hasPageHeading('# Cafe\u0301', 'Café')).toBe(true)
  for (const raw of ['# C#', '## C', '先读这里\n# C', '    # C', '# [C](url)', '# c', '~~~\n# C\n~~~', '# C 标题']) {
    expect(hasPageHeading(raw, 'C'), raw).toBe(false)
  }
  expect(hasPageHeading('# C', '')).toBe(false)
})
