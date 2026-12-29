import { describe, expect, it } from 'vitest'
import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import type { AssetDTO } from '../../api/types.gen'
import { breakLines, buildCanvasSvgSnapshot } from './canvasExportSvg'
import { computeBezierBetweenNodes, computeFirstView, computeFitViewport, frameContains, withFrameChildren } from './canvasHelpers'
import { figuresOf } from './canvasJsonModel'
import { placeWords } from './canvasLines'
import { asShown, CAPTION, foldedAway, placeFor } from './canvasLook'
import { nextZoom, zoomAt } from './canvasZoom'

const node = (over: Partial<CanvasNodeDTO>): CanvasNodeDTO => ({ id: 'n', board_id: 'default', kind: 'note', title: '', x: 0, y: 0, w: 260, h: 150, z_index: 1, created_at: '', updated_at: '', ...over })
const photo = (width: number, height: number) => ({ id: 'a', title: 'A', stage: 'spark', rating: 0, tags: [], blob: { sha256: 's', media_kind: 'image', family: 'photo', format: 'png', width, height, has_preview: true, thumb_url: '/t', preview_url: '/p' } }) as unknown as AssetDTO

describe('a card as large as it really is', () => {
  it('keeps a picture whole within the place it was given, and ends the card where the picture ends', () => {
    const wide = asShown(node({ kind: 'asset', ref_id: 'a', w: 276, h: 300 }), photo(1600, 800))
    expect(wide).toMatchObject({ w: 276, h: 138 + CAPTION })
    const tall = asShown(node({ kind: 'asset', ref_id: 'a', w: 276, h: 180 }), photo(600, 1200))
    expect(tall).toMatchObject({ w: 76, h: 152 + CAPTION })
  })

  it('leaves everything else as it is, and gives back the same card for the same card', () => {
    const note = node({})
    expect(asShown(note)).toBe(note)
    const picture = node({ kind: 'asset', ref_id: 'a', w: 276, h: 300 })
    const asset = photo(100, 100)
    expect(asShown(picture, asset)).toBe(asShown(picture, asset))
    const folded = node({ kind: 'asset', ref_id: 'a', collapsed: true })
    expect(asShown(folded, asset)).toBe(folded)
    expect(asShown(node({ kind: 'prototype', w: 280, h: 190, meta: { device_type: 'mobile' } }))).toMatchObject({ w: 75 })
  })

  it('makes room for a new picture in its own proportions', () => {
    expect(placeFor(photo(1000, 500))).toEqual({ w: 280, h: 140 + CAPTION })
    expect(placeFor(photo(500, 1000))).toEqual({ w: 180, h: 360 + CAPTION })
  })
})

describe('a folded group', () => {
  const inside = node({ id: 'in', x: 40, y: 80 })
  const group = node({ id: 'g', kind: 'frame', w: 400, h: 300, collapsed: true, meta: { inside: ['in'] } })

  it('holds what it was folded with and nothing that is put near it later', () => {
    expect(foldedAway([group, inside]).get('in')).toBe(group)
    expect(frameContains(group, inside)).toBe(true)
    expect(frameContains(group, node({ id: 'new', x: 60, y: 90 }))).toBe(false)
  })

  it('takes them along when it is moved, wherever they lie', () => {
    const far = node({ id: 'in', x: 4000, y: 80 })
    expect(withFrameChildren([group, far], new Set(['g'])).map((item) => item.id)).toEqual(['g', 'in'])
  })

  it('does not hide anything for a group that was folded before it remembered', () => {
    expect(foldedAway([{ ...group, meta: {} }, inside]).size).toBe(0)
  })
})

describe('how near one stands', () => {
  it('keeps the place under the pointer when the zoom changes', () => {
    const next = zoomAt({ x: 100, y: 50, zoom: 1 }, 2, 300, 250)
    // (200, 200) of the board lay under the pointer, and still does.
    expect([(300 - next.x) / next.zoom, (250 - next.y) / next.zoom]).toEqual([200, 200])
  })

  it('does not lose the small steps of a slow pinch', () => {
    let view = { x: 0, y: 0, zoom: 0.69 }
    for (let i = 0; i < 40; i++) view = zoomAt(view, view.zoom * 1.004, 0, 0)
    expect(view.zoom).toBeGreaterThan(0.79)
  })

  it('goes through round sizes, and stops at the ends', () => {
    expect(nextZoom(0.69, 1)).toBe(0.8)
    expect(nextZoom(0.69, -1)).toBe(0.67)
    expect(nextZoom(1, 1)).toBe(1.25)
    expect(nextZoom(2, 1)).toBe(2)
    expect(nextZoom(0.2, -1)).toBe(0.2)
  })

  it('shows all of a board, and the beginning of one that would be too small to read', () => {
    const groups = [node({ id: 'b', kind: 'frame', x: 760, y: 40, w: 690, h: 450 }), node({ id: 'a', kind: 'frame', x: 40, y: 40, w: 690, h: 450 })]
    expect(computeFirstView(groups, 1600, 900)).toEqual(computeFitViewport(groups, 1600, 900))
    const phone = computeFirstView(groups, 390, 700)
    expect(phone.zoom).toBe(0.5)
    expect(phone.x + 40 * phone.zoom).toBe(24)
  })
})

describe('lines between cards', () => {
  it('keep a distance from both of them', () => {
    const { path, flat, at } = computeBezierBetweenNodes(node({ id: 'a' }), node({ id: 'b', x: 600 }))
    expect(path.startsWith('M 271 75')).toBe(true)
    expect(path.endsWith('589 75')).toBe(true)
    expect(flat).toBe(true)
    expect(at(0.5)).toEqual({ x: 430, y: 75 })
  })
})

describe('the board as a picture', () => {
  it('breaks lines between characters and between words, and says when there is more', () => {
    expect(breakLines('把光留下来的十二种办法', 60, 12, 5)).toEqual(['把光留下来', '的十二种办', '法'])
    expect(breakLines('one two three four five', 60, 12, 2)).toEqual(['one two', 'three…'])
    expect(breakLines('', 60, 12, 2)).toEqual([])
  })

  it('keeps the lines somebody wrote, and says when some of them are left out', () => {
    expect(breakLines('· one\n\n· two', 200, 12, 5)).toEqual(['· one', '· two'])
    expect(breakLines('one\ntwo\nthree', 200, 12, 2)).toEqual(['one', 'two…'])
  })

  it('carries its pictures in itself, sets notes on paper and draws no boxes around words', () => {
    const svg = buildCanvasSvgSnapshot({
      boardTitle: 'A & B',
      nodes: [node({ id: 'p', kind: 'asset', title: 'Photo', w: 200, h: 128 }), node({ id: 't', kind: 'task', title: 'Do it', x: 300 }), node({ id: 'n', title: 'Note', body_md: 'Some words', x: 600 })],
      edges: [], pictures: new Map([['p', 'data:image/png;base64,AAAA']]),
    })
    expect(svg).toContain('A &amp; B')
    expect(svg).toContain('href="data:image/png;base64,AAAA"')
    expect(svg).toContain('Do it')
    const task = svg.slice(svg.indexOf('translate(300, 0)'), svg.indexOf('</g>', svg.indexOf('translate(300, 0)')))
    expect(task).toContain('<circle')
    // What lies under words is the board itself, there to keep the lines off them.
    const ground = /<rect x="-?\d+" y="-?\d+" width="\d+" height="\d+" fill="([^"]+)"/.exec(svg)![1]
    expect([...task.matchAll(/<rect[^>]*>/g)].map(([rect]) => rect)).toEqual([expect.stringContaining(`fill="${ground}"`)])
    expect(new DOMParser().parseFromString(svg, 'image/svg+xml').querySelector('parsererror')).toBeNull()
  })

  it('says what the things are called now, and lets lines go to the group a card was folded into', () => {
    const group = node({ id: 'g', kind: 'frame', title: 'Group', x: 600, collapsed: true, meta: { inside: ['in'] } })
    const task = node({ id: 't', kind: 'task', title: 'Old name' })
    const svg = buildCanvasSvgSnapshot({
      nodes: [task, group], ends: new Map([['t', task], ['g', group], ['in', group]]),
      edges: [{ id: 'e', board_id: 'default', source_node_id: 't', target_node_id: 'in', label: 'leads to', style: 'solid', created_at: '' }],
      says: new Map([['t', { name: 'New name', facts: 'P1', text: 'Plain words' }], ['g', { name: 'Group' }]]),
    })
    expect(svg).not.toContain('Old name')
    expect(svg).toContain('New name')
    expect(svg).toContain('Plain words')
    expect(svg).toContain('leads to')
    expect(svg.match(/marker-end/g)).toHaveLength(1)
  })
})

describe('the words of a line', () => {
  const [from, to] = [node({ id: 'a' }), node({ id: 'b', x: 400 })]
  const curve = computeBezierBetweenNodes(from, to)
  const cards = [from, to].map((item) => ({ x: item.x, y: item.y, w: item.w, h: 150 }))

  it('stand over the line, and are cut to the way between two cards where they are longer than it', () => {
    const short = placeWords([{ id: 'e', curve, words: 'short' }], cards).get('e')!
    expect(short).toMatchObject({ words: 'short', x: 330, anchor: 'middle' })
    expect(short.y).toBeLessThan(75)
    expect(placeWords([{ id: 'e', curve, words: 'this is far too long for so short a way' }], cards).get('e')!.words).toMatch(/^this is.*…$/)
  })

  it('do not lie on those of the line that goes back', () => {
    const back = computeBezierBetweenNodes(to, from)
    const places = placeWords([{ id: 'there', curve, words: 'there' }, { id: 'back', curve: back, words: 'and back' }], cards)
    expect(places.get('there')!.y).toBeLessThan(75)
    expect(places.get('back')!.y).toBeGreaterThan(75)
  })
})

describe('data in a note', () => {
  it('becomes the figure a document would make of it', () => {
    expect(figuresOf('[{"label":"Kept","value":"94%"}]')).toMatchObject([{ kind: 'metrics', items: [{ label: 'Kept', value: '94%' }] }])
    expect(figuresOf('{"title":"Where","labelHeader":"What","rows":[{"name":"Speed","local":"fast","cloud":"slow"}]}')).toEqual([
      { kind: 'comparison', title: 'Where', columns: ['What', 'local', 'cloud'].map((label) => ({ label, highlight: false })), rows: [{ label: 'Speed', values: ['fast', 'slow'] }] },
    ])
    expect(figuresOf('{"name":"Lens","length":"50 mm","open":true}')).toMatchObject([{ kind: 'cards', title: 'Lens', items: [{ tag: 'length', title: '50 mm' }, { tag: 'open', title: '✓' }] }])
    expect(figuresOf('["one","two"]')).toMatchObject([{ kind: 'cards', items: [{ title: 'one' }, { title: 'two' }] }])
  })

  it('is left as it was written where nothing can be drawn', () => {
    expect(figuresOf('{ not json')).toEqual([])
    expect(figuresOf('')).toEqual([])
    expect(figuresOf('{}')).toEqual([])
  })
})
