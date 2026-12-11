import { describe, expect, it } from 'vitest'
import { m20CanvasCopy, translateM20Canvas, type M20CanvasKey } from './m20CanvasCopy'

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

describe('M20 Lane 3 Canvas / Topics / Insights copy', () => {
  const keys = Object.keys(m20CanvasCopy.en) as M20CanvasKey[]

  it('has identical keys, no blanks, and matching placeholders in zh-CN and en', () => {
    expect(Object.keys(m20CanvasCopy['zh-CN']).sort()).toEqual([...keys].sort())
    for (const key of keys) {
      expect(m20CanvasCopy.en[key].trim(), `en ${key}`).not.toBe('')
      expect(m20CanvasCopy['zh-CN'][key].trim(), `zh-CN ${key}`).not.toBe('')
      expect(placeholders(m20CanvasCopy['zh-CN'][key]), `placeholders ${key}`).toEqual(
        placeholders(m20CanvasCopy.en[key]),
      )
    }
  })

  it('has genuine Chinese translations for every zh-CN key', () => {
    for (const key of keys) {
      expect(m20CanvasCopy['zh-CN'][key], key).toMatch(/\p{Script=Han}/u)
      expect(m20CanvasCopy['zh-CN'][key], key).not.toBe(m20CanvasCopy.en[key])
    }
  })

  it('interpolates parameters cleanly', () => {
    expect(translateM20Canvas('en', 'canvas.arrangeDone', { count: 4 })).toBe('Arranged 4 node(s)')
    expect(translateM20Canvas('zh-CN', 'canvas.arrangeDone', { count: 4 })).toBe('已整理 4 个节点')
    expect(translateM20Canvas('en', 'insights.goalProgressLabel', { done: 7, target: 10 })).toBe(
      '7 / 10 assets this week',
    )
  })
})
