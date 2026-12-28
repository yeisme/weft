import { describe, expect, it } from 'vitest'
import { isNumber, tableRows } from './tableText'

describe('tableRows', () => {
  it('reads quotes, separators and line breaks inside a field', () => {
    expect(tableRows('名称,备注\r\n"灯, 台","他说 ""好""\n第二行"\r\n').rows).toEqual([['名称', '备注'], ['灯, 台', '他说 "好"\n第二行']])
  })
  it('finds the separator by itself and keeps empty fields', () => {
    expect(tableRows('a\tb\tc\n1\t\t3').rows).toEqual([['a', 'b', 'c'], ['1', '', '3']])
    expect(tableRows('a;b\n1,5;2').rows).toEqual([['a', 'b'], ['1,5', '2']])
  })
  it('leaves out empty lines and says how many rows it did not keep', () => {
    expect(tableRows('a,b\n\n1,2\n3,4\n5,6', 2)).toEqual({ rows: [['a', 'b'], ['1', '2']], more: 2 })
    expect(tableRows('')).toEqual({ rows: [], more: 0 })
  })
  it('knows a number when it sees one', () => {
    expect(['1', '-2.5', '¥1,200', '35%'].every(isNumber)).toBe(true)
    expect(['', 'a1', '2026-12-25'].some(isNumber)).toBe(false)
  })
})
