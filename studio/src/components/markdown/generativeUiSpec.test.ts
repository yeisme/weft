import { describe, expect, it } from 'vitest'
import { parseWeftUi, specHasContent, UI_TONE_VAR, type UiSpec } from './generativeUiSpec'

function ok(source: string): UiSpec[] {
  const result = parseWeftUi(source)
  if (!result.ok) throw new Error(`expected a spec, got ${result.reason}`)
  return result.specs
}

describe('parseWeftUi · the five card kinds', () => {
  it('metrics: label/value/delta with the trend read from the delta sign', () => {
    const [spec] = ok(
      JSON.stringify({
        type: 'metrics',
        title: 'Q3',
        items: [
          { label: 'Revenue', value: '$1.2M', delta: '+12%' },
          { label: 'Churn', value: 3.1, delta: '−0.4%' },
          { label: 'NPS', value: 62, trend: 'flat', hint: 'unchanged' },
        ],
      }),
    )
    expect(spec).toMatchObject({ kind: 'metrics', title: 'Q3' })
    if (spec.kind !== 'metrics') throw new Error('kind')
    expect(spec.items.map((m) => [m.label, m.value, m.trend])).toEqual([
      ['Revenue', '$1.2M', 'up'],
      ['Churn', '3.1', 'down'],
      ['NPS', '62', 'flat'],
    ])
  })

  it('bar-chart: {label,value} rows, labels+values arrays, a {label:value} map and pairs; the model\'s own formatting wins', () => {
    const rows = ok('{"type":"bar-chart","data":[{"label":"Mon","value":12},{"label":"Tue","value":"1,200"},{"label":"Wed","value":"$3.4M"}]}')[0]
    if (rows.kind !== 'bar-chart') throw new Error('kind')
    expect(rows.bars.map((b) => [b.label, b.value, b.display])).toEqual([['Mon', 12, '12'], ['Tue', 1200, '1,200'], ['Wed', 3.4, '$3.4M']])
    expect(rows.horizontal).toBe(false)

    const split = ok('{"type":"chart","labels":["A","B"],"values":[3,5],"unit":"k"}')[0]
    if (split.kind !== 'bar-chart') throw new Error('kind')
    expect(split.bars.map((b) => [b.label, b.value])).toEqual([['A', 3], ['B', 5]])
    expect(split.unit).toBe('k')

    const map = ok('{"type":"bar","data":{"Mon":4,"Tue":6}}')[0]
    const pairs = ok('{"type":"bar","data":[["Mon",4],["Tue",6]]}')[0]
    const series = ok('{"type":"bar","series":[{"name":"s","data":[{"label":"x","value":1}]}]}')[0]
    for (const spec of [map, pairs]) {
      if (spec.kind !== 'bar-chart') throw new Error('kind')
      expect(spec.bars.map((b) => [b.label, b.value])).toEqual([['Mon', 4], ['Tue', 6]])
    }
    expect(series.kind === 'bar-chart' && series.bars).toHaveLength(1)
  })

  it('bar-chart goes horizontal for many bars or long labels, unless the card says otherwise; entries without a number are skipped', () => {
    const many = ok(`{"type":"bar-chart","data":[${Array.from({ length: 9 }, (_, i) => `{"label":"d${i}","value":${i}}`).join(',')}]}`)[0]
    const long = ok('{"type":"bar-chart","data":[{"label":"A very long label","value":1}]}')[0]
    const forced = ok('{"type":"bar-chart","orientation":"vertical","data":[{"label":"A very long label","value":1}]}')[0]
    const skipped = ok('{"type":"bar-chart","data":[{"label":"a","value":"n/a"},{"label":"b","value":2}]}')[0]
    expect([many, long, forced].map((s) => s.kind === 'bar-chart' && s.horizontal)).toEqual([true, true, false])
    expect(skipped.kind === 'bar-chart' && skipped.bars.map((b) => b.label)).toEqual(['b'])
  })

  it('comparison: columns (strings or objects with a highlight), rows as objects or arrays, ✓/— for booleans', () => {
    const spec = ok(
      JSON.stringify({
        type: 'comparison',
        columns: ['Free', { label: 'Pro', recommended: true }],
        rows: [{ label: 'Price', values: ['$0', '$9'] }, ['Export', false, true]],
      }),
    )[0]
    if (spec.kind !== 'comparison') throw new Error('kind')
    expect(spec.columns).toEqual([{ label: 'Free', highlight: false }, { label: 'Pro', highlight: true }])
    expect(spec.rows).toEqual([{ label: 'Price', values: ['$0', '$9'] }, { label: 'Export', values: ['—', '✓'] }])
  })

  it('timeline: steps with a normalised status; cards: items with a whitelisted tone', () => {
    const t = ok('{"type":"roadmap","steps":[{"title":"Kickoff","date":"Jan","status":"completed"},{"title":"Beta","state":"current"},"Launch"]}')[0]
    if (t.kind !== 'timeline') throw new Error('kind')
    expect(t.steps.map((s) => [s.title, s.status])).toEqual([['Kickoff', 'done'], ['Beta', 'active'], ['Launch', 'todo']])

    const c = ok('{"type":"cards","items":[{"title":"A","body":"b","tag":"new","tone":"ok"},{"title":"B","tone":"url(http://evil.test/x)"}]}')[0]
    if (c.kind !== 'cards') throw new Error('kind')
    expect(c.items.map((i) => i.tone)).toEqual(['ok', 'signal'])
  })

  it('accepts arrays, {blocks|components:[…]} containers, a typeless card list, trailing commas and kind aliases', () => {
    expect(ok('[{"type":"kpi","items":[{"label":"a","value":1}]},{"type":"steps","steps":["x"]}]').map((s) => s.kind)).toEqual(['metrics', 'timeline'])
    expect(ok('{"components":[{"type":"cards","items":[{"title":"x"}]}]}').map((s) => s.kind)).toEqual(['cards'])
    expect(ok('{"cards":[{"title":"x","body":"y"}]}')[0]).toMatchObject({ kind: 'cards', items: [{ title: 'x' }] })
    expect(ok('{"type":"metrics","items":[{"label":"a","value":1},],}')).toHaveLength(1)
  })
})

describe('parseWeftUi · untrusted input', () => {
  it('reports broken JSON (including a half-streamed fence) instead of throwing', () => {
    for (const partial of ['', '{', '{"type":"metrics","items":[{"label":"a"', '{not json}', 'null garbage']) {
      expect(parseWeftUi(partial)).toEqual({ ok: false, reason: 'json' })
    }
  })

  it('rejects unknown kinds and non-object entries by name', () => {
    expect(parseWeftUi('{"type":"sparkles"}')).toEqual({ ok: false, reason: 'unsupported', kind: 'sparkles' })
    expect(parseWeftUi('[1,2]')).toEqual({ ok: false, reason: 'unsupported' })
    expect(parseWeftUi('42')).toEqual({ ok: false, reason: 'unsupported' })
    expect(parseWeftUi('null')).toEqual({ ok: false, reason: 'unsupported' })
  })

  it('only ever yields theme tones — a payload cannot supply a CSS colour', () => {
    const spec = ok('{"type":"bar-chart","data":[{"label":"a","value":1,"color":"#ff0000"},{"label":"b","value":2,"tone":"danger"}]}')[0]
    if (spec.kind !== 'bar-chart') throw new Error('kind')
    for (const bar of spec.bars) expect(Object.keys(UI_TONE_VAR)).toContain(bar.tone)
    expect(spec.bars[1].tone).toBe('danger')
    expect(Object.values(UI_TONE_VAR).every((v) => /^var\(--[a-z0-9-]+\)$/.test(v))).toBe(true)
  })

  it('clamps counts and string lengths', () => {
    const spec = ok(JSON.stringify({ type: 'metrics', items: Array.from({ length: 40 }, (_, i) => ({ label: 'x'.repeat(500), value: i })) }))[0]
    if (spec.kind !== 'metrics') throw new Error('kind')
    expect(spec.items).toHaveLength(12)
    expect(spec.items[0].label.length).toBe(60)
  })

  it('knows when a valid card has nothing to draw', () => {
    expect(specHasContent(ok('{"type":"metrics","items":[]}')[0])).toBe(false)
    expect(specHasContent(ok('{"type":"bar-chart","data":[{"label":"a","value":"n/a"}]}')[0])).toBe(false)
    expect(specHasContent(ok('{"type":"timeline","steps":[{"title":"a"}]}')[0])).toBe(true)
  })
})
