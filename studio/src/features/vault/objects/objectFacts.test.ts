import type { AssetDTO } from '../../../api/types.gen'
import { describe, expect, it } from 'vitest'
import { headFacts, kindName, labelFacts } from './objectFacts'

const asset = (family: string, facts: AssetDTO['blob'] extends infer _ ? Record<string, unknown> : never): AssetDTO => ({
  id: family,
  blob: { family, facts } as unknown as AssetDTO['blob'],
} as AssetDTO)

describe('object facts', () => {
  it('says what a photo, film, font, table, and model contain in both languages', () => {
    const cases: Array<[string, AssetDTO, string[], string[]]> = [
      ['photo', asset('photo', { shutter: '1/125', aperture: 4, iso: 200, focal_mm: 50 }), ['1/125 s 快门', 'f/4 光圈', '200 感光度', '50 mm 焦距'], ['1/125 s Shutter', 'f/4 Aperture', '200 ISO', '50 mm Focal length']],
      ['film', { ...asset('video', { video_codec: 'H.264', fps: 24 }), blob: { family: 'video', duration_ms: 125000, facts: { video_codec: 'H.264', fps: 24 } } } as AssetDTO, ['2:05 时长', 'H.264 编码', '24 帧率'], ['2:05 Length', 'H.264 Codec', '24 Frames/s']],
      ['font', asset('font', { faces: 3, glyphs: 500, axes: ['wght'] }), ['3 款', '500 字形', '1 可变轴'], ['3 Styles', '500 Glyphs', '1 Axes']],
      ['table', asset('sheet', { sheets: [{ rows: 20, cols: 4 }] }), ['1 工作表', '20 行', '4 列'], ['1 Sheets', '20 Rows', '4 Columns']],
      ['model', asset('model', { triangles: 12, vertices: 20, materials: 2, animations: 1 }), ['12 面', '20 顶点', '2 材质', '1 动画'], ['12 Triangles', '20 Vertices', '2 Materials', '1 Animations']],
    ]

    for (const [name, value, zh, en] of cases) {
      expect(headFacts(value, true).map(([text, label]) => `${text} ${label}`), name).toEqual(zh)
      expect(headFacts(value, false).map(([text, label]) => `${text} ${label}`), name).toEqual(en)
    }
  })

  it('names a file by its extension where the format stands for many kinds', () => {
    const file = (format: string, original_name?: string) => ({ ...asset('code', {}), original_name, blob: { format, family: 'code' } }) as unknown as AssetDTO
    expect(kindName(file('code', '旧书布料.py'), true)).toBe('PY')
    expect(kindName(file('other', 'mix.als'), true)).toBe('ALS')
    expect(kindName(file('code'), true)).toBe('CODE')
    expect(kindName(file('jpeg', 'IMG_1.jpe'), true)).toBe('JPG')
  })

  it('says nothing about a missing value', () => {
    const empty = asset('photo', {})
    expect(headFacts(empty, true)).toEqual([])
    expect(headFacts(empty, false)).toEqual([])
    expect(labelFacts(empty, true)).toBe('FILE')
  })
})
