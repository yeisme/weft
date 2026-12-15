import { describe, expect, it } from 'vitest'
import {
  PROTO_PLAYBOOK_EN,
  PROTO_PLAYBOOK_ZH_CN,
  translateProtoPlaybook,
  type ProtoPlaybookKey,
} from './protoPlaybookCopy'

function extractPlaceholders(str: string): string[] {
  return [...str.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
}

describe('protoPlaybookCopy EN / zh-CN parity', () => {
  it('maintains 100% key and placeholder parity', () => {
    const enKeys = Object.keys(PROTO_PLAYBOOK_EN).sort() as ProtoPlaybookKey[]
    const zhKeys = Object.keys(PROTO_PLAYBOOK_ZH_CN).sort() as ProtoPlaybookKey[]
    expect(zhKeys).toEqual(enKeys)

    for (const key of enKeys) {
      expect(PROTO_PLAYBOOK_EN[key].trim().length, `empty EN ${key}`).toBeGreaterThan(0)
      expect(PROTO_PLAYBOOK_ZH_CN[key].trim().length, `empty ZH ${key}`).toBeGreaterThan(0)
      expect(extractPlaceholders(PROTO_PLAYBOOK_ZH_CN[key]), `placeholder mismatch ${key}`).toEqual(
        extractPlaceholders(PROTO_PLAYBOOK_EN[key]),
      )
    }
  })

  it('interpolates counts cleanly in both locales', () => {
    expect(translateProtoPlaybook('en', 'proto.screensCount', { count: 3 })).toBe('3 screens')
    expect(translateProtoPlaybook('zh-CN', 'proto.screensCount', { count: 3 })).toBe('3 个屏幕')
    expect(translateProtoPlaybook('zh-CN', 'pb.useCount', { count: 7 })).toBe('复用 7 次')
  })
})
