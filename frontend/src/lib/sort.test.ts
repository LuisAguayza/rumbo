import { describe, expect, test } from 'vitest'
import { apiSort, byText, sortRows } from './sort'

describe('sortRows', () => {
  const rows = [
    { n: 2, s: 'Ñandú' },
    { n: 10, s: 'ábaco' },
    { n: 1, s: 'Zeta' },
  ]
  const comparators = {
    numero: (a: (typeof rows)[0], b: (typeof rows)[0]) => a.n - b.n,
    texto: (a: (typeof rows)[0], b: (typeof rows)[0]) => byText(a.s, b.s),
  }

  test('without a sort, keeps the order it came in', () => {
    expect(sortRows(rows, '', comparators)).toEqual(rows)
    expect(sortRows(rows, 'otra', comparators)).toEqual(rows)
  })

  test('ascending and descending', () => {
    expect(sortRows(rows, 'numero', comparators).map((r) => r.n)).toEqual([1, 2, 10])
    expect(sortRows(rows, '-numero', comparators).map((r) => r.n)).toEqual([10, 2, 1])
  })

  test('text sorts as in spanish, ignoring case and accents', () => {
    expect(sortRows(rows, 'texto', comparators).map((r) => r.s)).toEqual(['ábaco', 'Ñandú', 'Zeta'])
  })

  test('does not touch the original', () => {
    const copy = [...rows]
    sortRows(rows, '-numero', comparators)
    expect(rows).toEqual(copy)
  })
})

describe('apiSort', () => {
  test('translates the column and the direction', () => {
    expect(apiSort('peso', { peso: 'weight_kg' })).toEqual({ sort: 'weight_kg', dir: 'asc' })
    expect(apiSort('-peso', { peso: 'weight_kg' })).toEqual({ sort: 'weight_kg', dir: 'desc' })
    expect(apiSort('', { peso: 'weight_kg' })).toEqual({})
  })
})
