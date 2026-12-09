import { describe, expect, it } from 'vitest'
import { agentCopy, m15AgentCopy } from './m15AgentCopy'

describe('M15 agent copy', () => {
  it('has matching, translated labels and interpolation tokens for every key', () => {
    const keys = Object.keys(m15AgentCopy.en) as Array<keyof typeof m15AgentCopy.en>
    expect(Object.keys(m15AgentCopy['zh-CN']).sort()).toEqual([...keys].sort())
    for (const key of keys) {
      const zh = m15AgentCopy['zh-CN'][key]
      expect(zh).toMatch(/\p{Script=Han}/u)
      expect(zh.match(/\{\w+\}/g)).toEqual(m15AgentCopy.en[key].match(/\{\w+\}/g))
    }
    expect(agentCopy('zh-CN', 'queued', { count: 2 })).toBe('已排队追问（2 条）')
    expect(agentCopy('en', 'prompt', { title: 'First draft' })).toContain('First draft')
  })
})
