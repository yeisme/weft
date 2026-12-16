import { describe, expect, it } from 'vitest'
import { decryptChunk, parseShareCode } from './viewerCrypto'

describe('static viewer share codes', () => {
  it('parses formatted Crockford codes with ambiguity aliases', () => {
    const canonical = parseShareCode('0024-H36H-2NCS-VRH6-DAQF-6DVV-QZ')
    const aliased = parseShareCode('0024 H36H 2NCS VRH6 DAQF 6DVV QZ'.replace('H', 'H').replace('0', 'O'))
    expect([...canonical]).toEqual([...aliased])
    expect(canonical).toHaveLength(16)
  })

  it('rejects malformed codes before touching crypto', () => {
    expect(() => parseShareCode('too-short')).toThrow('Invalid share code')
    expect(() => parseShareCode('ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZ')).toThrow('Invalid share code')
  })

  it('decrypts the shared chunk golden vector', async () => {
    const hex = (value: string) => Uint8Array.from(value.match(/.{2}/g) ?? [], (part) => Number.parseInt(part, 16))
    const plain = await decryptChunk(hex('3031323334353637383961626364656630313233343536373839616263646566'), '00112233445566778899aabbccddeeff', 0, 1, hex('a91ccd65776d7f3b8758efe3878b1bab91d9180ab31f8f753e207fbe'))
    expect(new TextDecoder().decode(plain)).toBe('golden chunk')
  })
})
