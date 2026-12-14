import { describe, expect, it } from 'vitest'
import {
  RULES,
  VARIANTS,
  findMinimalForts,
  fortDefinition,
  forcingNumber,
  makeGraph,
  maximumDisjointPacking,
  normalizeParams,
  passesFortTest,
} from './index'
import { computeFortsResult } from '../forcing-analysis'

const fromEdges = (n, edges) => {
  const m = Array.from({ length: n }, () => Array(n).fill(0))
  for (const [a, b] of edges) {
    m[a][b] = 1
    m[b][a] = 1
  }
  return m
}
const path = n => fromEdges(n, Array.from({ length: n - 1 }, (_, i) => [i, i + 1]))
const cycle = n => fromEdges(n, Array.from({ length: n }, (_, i) => [i, (i + 1) % n]))
const complete = n => fromEdges(n, Array.from({ length: n }, (_, i) => Array.from({ length: n - i - 1 }, (_, j) => [i, i + j + 1])).flat())
const star = leaves => fromEdges(leaves + 1, Array.from({ length: leaves }, (_, i) => [0, i + 1]))
const petersen = fromEdges(10, [
  [0, 1], [1, 2], [2, 3], [3, 4], [4, 0],
  [0, 5], [1, 6], [2, 7], [3, 8], [4, 9],
  [5, 7], [7, 9], [9, 6], [6, 8], [8, 5],
])
const seededRandom = seed => () => {
  seed = (seed * 1103515245 + 12345) % 2147483648
  return seed / 2147483648
}
const randomGraphs = (count, seed, minN = 2, maxN = 7) => {
  const random = seededRandom(seed)
  return Array.from({ length: count }, () => {
    const n = minN + Math.floor(random() * (maxN - minN + 1))
    const p = 0.15 + random() * 0.6
    const m = Array.from({ length: n }, () => Array(n).fill(0))
    for (let i = 0; i < n; i += 1) for (let j = i + 1; j < n; j += 1) if (random() < p) m[i][j] = m[j][i] = 1
    return m
  })
}

const subsets = n => Array.from({ length: 2 ** n }, (_, mask) => [...Array(n).keys()].filter(v => mask & (1 << v)))

const FORT_VARIANTS = ['standard', 'psd', 'skew', 'looped', 'k-forcing', 'power-domination', 'fault-tolerant']

// The defining property: a set passes the fort test exactly when the rule
// itself says it is a forcing set.
const expectFortsMatchRule = (rows, variant, rawParams = {}) => {
  const params = normalizeParams(variant, rawParams)
  const graph = makeGraph(rows)
  const { forts } = findMinimalForts(rows, variant, params)
  for (const set of subsets(rows.length)) {
    const forces = RULES[variant].isForcingSet(graph, set, params)
    expect(passesFortTest(rows, variant, params, set, forts), `${ variant } ${ JSON.stringify(params) } {${ set }}`).toBe(forces)
  }
}

describe('forts', () => {
  it('are defined for every variant except transmission and the bounded chain rules', () => {
    const undefinedIds = VARIANTS.filter(v => !fortDefinition(v.id)).map(v => v.id)
    expect(undefinedIds).toEqual(['transmission', 'bounded-chain-simultaneous', 'bounded-chain-sequential'])
    expect(findMinimalForts(petersen, 'transmission')).toEqual({ defined: false, variant: 'transmission' })
  })

  it('describe the forcing sets of each variant on small graphs', () => {
    const graphs = [path(4), cycle(5), complete(4), star(3), petersen, fromEdges(3, [])]
    for (const rows of graphs) {
      for (const variant of FORT_VARIANTS) expectFortsMatchRule(rows, variant)
    }
    expectFortsMatchRule(petersen, 'k-forcing', { k: 3 })
    expectFortsMatchRule(cycle(5), 'fault-tolerant', { faults: 2 })
    expectFortsMatchRule(petersen, 'looped', { loopedVertices: [0, 2, 7] })
  })

  it('describe the forcing sets of each variant on random graphs', () => {
    const random = seededRandom(17)
    for (const rows of randomGraphs(40, 3)) {
      for (const variant of FORT_VARIANTS) expectFortsMatchRule(rows, variant)
      const loopedVertices = [...Array(rows.length).keys()].filter(() => random() < 0.4)
      expectFortsMatchRule(rows, 'looped', { loopedVertices })
      expectFortsMatchRule(rows, 'k-forcing', { k: 1 + Math.floor(random() * 3) })
      expectFortsMatchRule(rows, 'fault-tolerant', { faults: 1 + Math.floor(random() * 2) })
    }
  })

  it('give the known zero forcing forts of small graphs', () => {
    // C5: the minimal forts are the five sets {i, i + 1, i + 3}, and any two
    // of them meet.
    const c5 = findMinimalForts(cycle(5), 'standard')
    expect(c5.count).toBe(5)
    expect(c5.forts.every(fort => fort.length === 3)).toBe(true)
    expect(c5.fortNumber).toBe(1)
    const k4 = findMinimalForts(complete(4), 'standard')
    // In K_n a fort is any set of at least two vertices.
    expect(k4.forts).toEqual([[0, 1], [0, 2], [1, 2], [0, 3], [1, 3], [2, 3]])
    expect(k4.fortNumber).toBe(2)
    expect(k4.lowerBound).toBe(2)
  })

  it('bound the forcing number from below', () => {
    for (const rows of [...randomGraphs(20, 8), petersen]) {
      for (const variant of ['standard', 'psd', 'skew', 'k-forcing']) {
        const result = findMinimalForts(rows, variant)
        expect(result.fortNumberExact).toBe(true)
        expect(result.lowerBound).toBeLessThanOrEqual(forcingNumber(rows, variant))
      }
      const ft = findMinimalForts(rows, 'fault-tolerant', { faults: 1 })
      const ftNumber = forcingNumber(rows, 'fault-tolerant', { faults: 1 })
      if (ftNumber !== null) expect(ft.lowerBound).toBeLessThanOrEqual(ftNumber)
      expect(findMinimalForts(rows, 'power-domination').lowerBound).toBeNull()
    }
  })

  it('packs disjoint sets exactly', () => {
    expect(maximumDisjointPacking([0b011, 0b110, 0b100, 0b001]).packing.length).toBe(2)
    expect(maximumDisjointPacking([]).packing).toEqual([])
    // A budget that runs out still returns a valid packing.
    const masks = Array.from({ length: 60 }, (_, i) => (1 << (i % 20)) | (1 << ((i * 7 + 3) % 20)))
    const { packing, exact } = maximumDisjointPacking(masks, () => {}, 1)
    expect(exact).toBe(false)
    let used = 0
    for (const mask of packing) {
      expect(mask & used).toBe(0)
      used |= mask
    }
  })

  it('refuse graphs above the vertex limit', () => {
    expect(() => findMinimalForts(path(21), 'standard')).toThrow(/at most 20 vertices/)
  })

  it('run through the worker entry point', () => {
    const result = computeFortsResult({
      adjacencyData: petersen.map(row => Float64Array.from(row)),
      variant: 'standard',
      params: {},
    })
    expect(result.defined).toBe(true)
    expect(result.lowerBound).toBeLessThanOrEqual(5)
    expect(computeFortsResult({ adjacencyData: petersen, variant: 'bounded-chain-sequential' }).defined).toBe(false)
  })
})
