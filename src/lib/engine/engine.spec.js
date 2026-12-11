/* global BigInt */
import { describe, expect, it } from 'vitest'
import {
  VARIANTS,
  automorphismGroup,
  findMinimumForcingSets,
  forcingNumber,
  makeGraph,
  normalizeParams,
  orbitOfSet,
  RULES,
  allowedForces,
  applyChosenForce,
  completingOrder,
  coloredVerticesOf,
  isFullyColored,
  startProcess,
  stepProcess,
  vertexWeights,
} from './index'
import { loopedZeroForcingNumber, buildAdjacencyMasks, maskFromVertices } from '../forcing/compute-core'

// ---------------------------------------------------------------------------
// Graph builders
// ---------------------------------------------------------------------------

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
const completeBipartite = (a, b) => fromEdges(a + b, Array.from({ length: a }, (_, i) => Array.from({ length: b }, (_, j) => [i, a + j])).flat())
const hypercube = d => {
  const n = 2 ** d
  const edges = []
  for (let v = 0; v < n; v += 1) for (let bit = 0; bit < d; bit += 1) if (v < (v ^ (1 << bit))) edges.push([v, v ^ (1 << bit)])
  return fromEdges(n, edges)
}
const petersen = fromEdges(10, [
  [0, 1], [1, 2], [2, 3], [3, 4], [4, 0],
  [0, 5], [1, 6], [2, 7], [3, 8], [4, 9],
  [5, 7], [7, 9], [9, 6], [6, 8], [8, 5],
])

const seededRandom = seed => () => {
  seed = (seed * 1103515245 + 12345) % 2147483648
  return seed / 2147483648
}
const randomGraphs = (count, seed, minN = 3, maxN = 8) => {
  const random = seededRandom(seed)
  return Array.from({ length: count }, () => {
    const n = minN + Math.floor(random() * (maxN - minN + 1))
    const p = 0.2 + random() * 0.5
    const m = Array.from({ length: n }, () => Array(n).fill(0))
    for (let i = 0; i < n; i += 1) for (let j = i + 1; j < n; j += 1) if (random() < p) m[i][j] = m[j][i] = 1
    return m
  })
}

const number = (rows, variant, params) => forcingNumber(rows, variant, params)

// ---------------------------------------------------------------------------
// Known values
// ---------------------------------------------------------------------------

describe('zero forcing numbers of standard families', () => {
  it.each([
    ['P5', path(5), 1],
    ['C6', cycle(6), 2],
    ['K4', complete(4), 3],
    ['K1,4', star(4), 3],
    ['K3,3', completeBipartite(3, 3), 4],
    ['Q3', hypercube(3), 4],
    ['Petersen', petersen, 5],
  ])('Z(%s)', (name, rows, expected) => {
    expect(number(rows, 'standard')).toBe(expected)
  })
})

describe('PSD, skew, k-forcing and power domination', () => {
  it('PSD: trees have Z+ = 1, Z+(K_n) = n - 1, Z+(C_n) = 2', () => {
    expect(number(star(5), 'psd')).toBe(1)
    expect(number(path(6), 'psd')).toBe(1)
    expect(number(complete(5), 'psd')).toBe(4)
    expect(number(cycle(7), 'psd')).toBe(2)
  })

  it('skew: Z-(P_n) is 0 for even n and 1 for odd n, Z-(K_n) = n - 2', () => {
    expect(number(path(6), 'skew')).toBe(0)
    expect(number(path(5), 'skew')).toBe(1)
    expect(number(complete(5), 'skew')).toBe(3)
  })

  it('k-forcing: k = 1 is zero forcing, and Z_k(K_1,n) = n - k', () => {
    for (const rows of [petersen, cycle(6), star(4)]) {
      expect(number(rows, 'k-forcing', { k: 1 })).toBe(number(rows, 'standard'))
    }
    expect(number(star(5), 'k-forcing', { k: 2 })).toBe(3)
    expect(number(star(5), 'k-forcing', { k: 3 })).toBe(2)
  })

  it('power domination of paths, cycles, complete and complete bipartite graphs', () => {
    expect(number(path(7), 'power-domination')).toBe(1)
    expect(number(cycle(8), 'power-domination')).toBe(1)
    expect(number(complete(6), 'power-domination')).toBe(1)
    expect(number(completeBipartite(3, 3), 'power-domination')).toBe(2)
  })
})

describe('fault-tolerant zero forcing', () => {
  it('one fault on P5 needs both ends', () => {
    const result = findMinimumForcingSets(path(5), 'fault-tolerant', { faults: 1 })
    expect(result.number).toBe(2)
    expect(result.sets).toEqual([[0, 4]])
  })

  it('two faults on P5 need four vertices', () => {
    expect(number(path(5), 'fault-tolerant', { faults: 2 })).toBe(4)
  })

  it('reports no set when there are more faults than the graph can absorb', () => {
    expect(number(path(3), 'fault-tolerant', { faults: 5 })).toBe(null)
  })
})

// ---------------------------------------------------------------------------
// Transmission matches the reference implementation
// ---------------------------------------------------------------------------

// Line-for-line port of abzerosgame / is_ab_forcing_set from
// hunnellm/ProportionalZeroForcing (proportional.py).
const referenceTransmissionWeights = (g, B, alpha, beta) => {
  const n = g.length
  const unfilled = new Set([...Array(n).keys()].filter(v => !B.includes(v)))
  const filled = new Set(B)
  const weights = Array(n).fill(0)
  for (const v of filled) weights[v] = 1
  const collected = new Set()
  let again = true
  while (again) {
    again = false
    const UF = new Set(unfilled)
    for (const x of [...filled]) {
      const D = [...Array(n).keys()].filter(j => g[x][j] === 1 && UF.has(j))
      if (D.length === 1 && !collected.has(`${ x },${ D[0] }`)) {
        again = true
        const d = D[0]
        weights[d] += alpha * weights[x]
        collected.add(`${ x },${ d }`)
        if (weights[d] >= beta) {
          filled.add(d)
          unfilled.delete(d)
        }
      }
    }
  }
  return weights
}

const subsetsOf = n => Array.from({ length: 2 ** n }, (_, mask) => [...Array(n).keys()].filter(v => (mask >> v) & 1))

describe('transmission forcing', () => {
  it('agrees with the reference implementation on every subset of random graphs', () => {
    for (const rows of randomGraphs(40, 11, 2, 7)) {
      const graph = makeGraph(rows)
      for (const [alpha, beta] of [[1, 1], [0.5, 0.5], [0.5, 0.75], [0.3, 0.2]]) {
        const params = normalizeParams('transmission', { alpha, beta })
        for (const set of subsetsOf(rows.length)) {
          const expected = referenceTransmissionWeights(rows, set, alpha, beta).every(w => w >= beta)
          expect(RULES.transmission.isForcingSet(graph, set, params)).toBe(expected)
        }
      }
    }
  })

  it('a vertex keeps every transmission it receives in the round it fills', () => {
    // K_1,3 with alpha = beta = 1/2: two leaves each send 1/2 to the center,
    // which reaches weight 1 and then sends 1/2 to the last leaf. The old
    // analysis code stopped counting once the center reached 1/2 and gave 3.
    expect(number(star(3), 'transmission', { alpha: 0.5, beta: 0.5 })).toBe(2)
  })

  it('with alpha = beta = 1 equals zero forcing', () => {
    for (const rows of randomGraphs(20, 3)) {
      expect(number(rows, 'transmission', { alpha: 1, beta: 1 })).toBe(number(rows, 'standard'))
    }
  })
})

// ---------------------------------------------------------------------------
// Looped forcing matches compute-core (the port of python/loop_zf.py)
// ---------------------------------------------------------------------------

describe('looped forcing', () => {
  it('agrees with compute-core for random loop configurations', async () => {
    const random = seededRandom(5)
    for (const rows of randomGraphs(30, 9)) {
      const loopedVertices = [...Array(rows.length).keys()].filter(() => random() < 0.4)
      const { adjMask, n } = buildAdjacencyMasks(rows)
      const expected = await loopedZeroForcingNumber({
        adjMask, n, loopMask: maskFromVertices(loopedVertices), fullMask: (1 << n) - 1,
      })
      const result = findMinimumForcingSets(rows, 'looped', { loopedVertices })
      expect(result.number).toBe(expected.number)
      expect(result.sets).toEqual(expected.sets)
    }
  })

  it('with no loops is skew forcing', () => {
    for (const rows of randomGraphs(20, 4)) {
      expect(number(rows, 'looped', { loopedVertices: [] })).toBe(number(rows, 'skew'))
    }
  })
})

// ---------------------------------------------------------------------------
// Bounded chain forcing
// ---------------------------------------------------------------------------

// Exhaustive search over every order of single forces, with no shortcuts.
const referenceSequential = (rows, set, r) => {
  const n = rows.length
  const seen = new Set()
  const go = weights => {
    if (weights.every(w => w > 0)) return true
    const key = weights.join(',')
    if (seen.has(key)) return false
    seen.add(key)
    for (let u = 0; u < n; u += 1) {
      if (weights[u] < 2) continue
      const white = [...Array(n).keys()].filter(x => rows[u][x] === 1 && weights[x] === 0)
      if (white.length !== 1) continue
      const next = weights.slice()
      next[white[0]] = weights[u] - 1
      if (go(next)) return true
    }
    return false
  }
  return go(Array.from({ length: n }, (_, v) => (set.includes(v) ? r : 0)))
}

describe('bounded chain forcing', () => {
  it('a single end vertex forces a path exactly when the path has at most r vertices', () => {
    for (const variant of ['bounded-chain-simultaneous', 'bounded-chain-sequential']) {
      const graph = makeGraph(path(5))
      expect(RULES[variant].isForcingSet(graph, [0], { r: 5 })).toBe(true)
      expect(RULES[variant].isForcingSet(graph, [0], { r: 4 })).toBe(false)
      expect(number(path(5), variant, { r: 3 })).toBe(2)
    }
  })

  it('with r at least n both rules equal zero forcing', () => {
    for (const rows of randomGraphs(20, 21)) {
      const r = rows.length
      expect(number(rows, 'bounded-chain-simultaneous', { r })).toBe(number(rows, 'standard'))
      expect(number(rows, 'bounded-chain-sequential', { r })).toBe(number(rows, 'standard'))
    }
  })

  it('the sequential rule agrees with an exhaustive search over force orders', () => {
    for (const rows of randomGraphs(40, 31, 3, 7)) {
      const graph = makeGraph(rows)
      for (const r of [2, 3, 4]) {
        for (const set of subsetsOf(rows.length)) {
          expect(RULES['bounded-chain-sequential'].isForcingSet(graph, set, { r })).toBe(referenceSequential(rows, set, r))
        }
      }
    }
  })

  it('every simultaneous forcing set is a sequential forcing set', () => {
    for (const rows of randomGraphs(30, 41, 3, 7)) {
      const graph = makeGraph(rows)
      for (const r of [2, 3]) {
        for (const set of subsetsOf(rows.length)) {
          if (RULES['bounded-chain-simultaneous'].isForcingSet(graph, set, { r })) {
            expect(RULES['bounded-chain-sequential'].isForcingSet(graph, set, { r })).toBe(true)
          }
        }
      }
    }
  })
})

// ---------------------------------------------------------------------------
// Symmetry
// ---------------------------------------------------------------------------

const permutations = n => {
  if (n === 0) return [[]]
  return permutations(n - 1).flatMap(p => Array.from({ length: n }, (_, i) => [...p.slice(0, i), n - 1, ...p.slice(i)]))
}
const bruteForceAutomorphisms = rows => permutations(rows.length).filter(p => rows.every((row, i) => row.every((entry, j) => rows[p[i]][p[j]] === entry)))

describe('automorphism group', () => {
  it.each([
    ['P5', path(5), 2n],
    ['C6', cycle(6), 12n],
    ['K4', complete(4), 24n],
    ['K3,3', completeBipartite(3, 3), 72n],
    ['Q3', hypercube(3), 48n],
    ['Q4', hypercube(4), 384n],
    ['Petersen', petersen, 120n],
    ['K10', complete(10), 3628800n],
  ])('|Aut(%s)|', (name, rows, expected) => {
    const group = automorphismGroup(makeGraph(rows))
    expect(group.complete).toBe(true)
    expect(group.order).toBe(expected)
  })

  it('matches brute force on random graphs', () => {
    for (const rows of randomGraphs(40, 51, 3, 7)) {
      const group = automorphismGroup(makeGraph(rows))
      expect(group.order).toBe(BigInt(bruteForceAutomorphisms(rows).length))
    }
  })

  it('respects vertex colors', () => {
    const group = automorphismGroup(makeGraph(cycle(6)), { vertexColors: [1, 0, 0, 0, 0, 0] })
    expect(group.order).toBe(2n)
  })
})

describe('orbits of minimum forcing sets', () => {
  it('match brute-force orbit counts on random graphs', () => {
    for (const rows of randomGraphs(25, 61, 3, 7)) {
      const autos = bruteForceAutomorphisms(rows)
      for (const variant of ['standard', 'psd']) {
        const result = findMinimumForcingSets(rows, variant)
        const keys = new Set(result.sets.map(s => s.join(',')))
        const seen = new Set()
        let orbits = 0
        for (const set of result.sets) {
          const key = set.join(',')
          if (seen.has(key)) continue
          orbits += 1
          for (const p of autos) {
            const image = set.map(v => p[v]).sort((a, b) => a - b).join(',')
            expect(keys.has(image)).toBe(true)
            seen.add(image)
          }
        }
        expect(result.orbits.length).toBe(orbits)
        expect(result.orbits.reduce((sum, o) => sum + o.size, 0)).toBe(result.totalSets)
      }
    }
  })

  it('Petersen: 3 orbits of minimum zero forcing sets, |Aut| = 120', () => {
    const result = findMinimumForcingSets(petersen, 'standard')
    expect(result.number).toBe(5)
    expect(result.orbits).toHaveLength(3)
    expect(result.automorphismGroupOrder).toBe('120')
    const first = result.orbits[0]
    expect(orbitOfSet(first.representative, result.generators)).toHaveLength(first.size)
  })

  it('every set is labelled with the orbit of its representative', () => {
    const result = findMinimumForcingSets(cycle(6), 'standard')
    result.sets.forEach((set, i) => {
      const orbit = result.orbits[result.orbitOfSet[i]]
      expect(orbitOfSet(orbit.representative, result.generators).map(s => s.join(','))).toContain(set.join(','))
    })
  })

  it('stores at most maxStoredSets sets and reports truncation', () => {
    const result = findMinimumForcingSets(complete(6), 'standard', {}, { maxStoredSets: 3 })
    expect(result.totalSets).toBe(6)
    expect(result.sets).toHaveLength(3)
    expect(result.truncated).toBe(true)
  })

  it('can be cancelled from poll', () => {
    expect(() => findMinimumForcingSets(petersen, 'standard', {}, {
      poll: () => {
        throw new Error('cancelled')
      },
    })).toThrow('cancelled')
  })
})

describe('variant registry', () => {
  it('has a rule for every variant', () => {
    for (const variant of VARIANTS) {
      expect(RULES[variant.id], variant.id).toBeDefined()
      expect(() => findMinimumForcingSets(path(4), variant.id)).not.toThrow()
    }
  })

  it('clamps parameters and fills defaults', () => {
    expect(normalizeParams('transmission', { alpha: 7 })).toEqual({ alpha: 1, beta: 0.5 })
    expect(normalizeParams('k-forcing', { k: '0' })).toEqual({ k: 1 })
    expect(normalizeParams('looped', { loopedVertices: new Set([3, 1, 3]) })).toEqual({ loopedVertices: [1, 3] })
  })

  it('accepts typed-array rows', () => {
    const rows = petersen.map(row => Float64Array.from(row))
    expect(number(rows, 'standard')).toBe(5)
  })
})

describe('computeVariantResult (worker entry point)', () => {
  it('reports progress and accepts typed-array rows', async () => {
    const { computeVariantResult } = await import('../forcing-analysis')
    const progress = []
    const result = computeVariantResult({
      adjacencyData: petersen.map(row => Float64Array.from(row)),
      variant: 'power-domination',
      onProgress: p => progress.push(p),
    })
    expect(result.number).toBeGreaterThan(0)
    expect(progress.length).toBeGreaterThan(0)
    expect(progress[progress.length - 1].found).toBe(result.totalSets)
  })
})

// ---------------------------------------------------------------------------
// Step-through helpers
// ---------------------------------------------------------------------------

const runToEnd = (graph, variant, params, set) => {
  let state = startProcess(graph, variant, params, set)
  for (let i = 0; i < 1000; i += 1) {
    const { forces, state: next } = stepProcess(graph, variant, params, state)
    if (forces.length === 0) return state
    state = next
  }
  throw new Error('did not stop')
}

describe('step-through helpers', () => {
  it('stepping a set to the end agrees with isForcingSet for every round-based rule', () => {
    const roundBased = VARIANTS.filter(v => !v.sequential).map(v => v.id)
    for (const rows of randomGraphs(15, 51, 3, 7)) {
      const graph = makeGraph(rows)
      for (const variant of roundBased) {
        const params = normalizeParams(variant, { loopedVertices: [0] })
        for (const set of subsetsOf(rows.length)) {
          const done = isFullyColored(runToEnd(graph, variant, params, set))
          // Fault tolerance is a property of the set, not of the process.
          const expected = variant === 'fault-tolerant'
            ? RULES.standard.isForcingSet(graph, set, params)
            : RULES[variant].isForcingSet(graph, set, params)
          expect(done).toBe(expected)
        }
      }
    }
  })

  it('power domination colors the closed neighborhood on the first step', () => {
    const graph = makeGraph(path(7))
    const state = startProcess(graph, 'power-domination', {}, [3])
    const { forces, state: next } = stepProcess(graph, 'power-domination', {}, state)
    expect(forces.map(([, x]) => x).sort()).toEqual([2, 4])
    expect([...coloredVerticesOf(next)].sort()).toEqual([2, 3, 4])
  })

  it('shows transmission weights and bounded chain weights on colored vertices', () => {
    const graph = makeGraph(path(3))
    let state = startProcess(graph, 'transmission', { alpha: 0.5, beta: 0.5 }, [0])
    state = stepProcess(graph, 'transmission', { alpha: 0.5, beta: 0.5 }, state).state
    expect(vertexWeights('transmission', state)).toEqual([1, 0.5, 0])
    let chain = startProcess(graph, 'bounded-chain-simultaneous', { r: 3 }, [0])
    chain = stepProcess(graph, 'bounded-chain-simultaneous', { r: 3 }, chain).state
    expect(vertexWeights('bounded-chain-simultaneous', chain)).toEqual([3, 2, null])
    expect(vertexWeights('standard', chain)).toBeNull()
  })

  it('a chosen sequential force gives its target one less than the forcing weight', () => {
    const graph = makeGraph(path(4))
    const params = { r: 3 }
    const state = startProcess(graph, 'bounded-chain-sequential', params, [0, 3])
    const forces = allowedForces(graph, 'bounded-chain-sequential', params, state)
    expect(forces).toEqual([[0, 1], [3, 2]])
    const next = applyChosenForce(graph, 'bounded-chain-sequential', params, state, [3, 2])
    expect(vertexWeights('bounded-chain-sequential', next)).toEqual([3, null, 2, 3])
  })

  it('the completing order for the sequential rule really colors every vertex', () => {
    const params = { r: 3 }
    for (const rows of randomGraphs(30, 61, 3, 7)) {
      const graph = makeGraph(rows)
      for (const set of subsetsOf(rows.length)) {
        const start = startProcess(graph, 'bounded-chain-sequential', params, set)
        const order = completingOrder(graph, 'bounded-chain-sequential', params, start)
        expect(order !== null).toBe(referenceSequential(rows, set, 3))
        if (!order) continue
        let state = start
        for (const force of order) {
          const allowed = allowedForces(graph, 'bounded-chain-sequential', params, state)
          expect(allowed).toContainEqual(force)
          state = applyChosenForce(graph, 'bounded-chain-sequential', params, state, force)
        }
        expect(isFullyColored(state)).toBe(true)
      }
    }
  })
})
