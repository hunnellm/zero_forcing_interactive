/**
 * forts.js - forts for the forcing variants that have them.
 *
 * For a monotone forcing rule, a fort is a nonempty set F of vertices such
 * that coloring every vertex outside F forces nothing into F. A set S forces
 * the whole graph exactly when it meets every fort (for the rules listed
 * with `test: 'meets'`), so the minimal forts and the fort number (the most
 * pairwise disjoint forts) describe the forcing sets from the other side.
 *
 * Transmission and the bounded chain rules have no fort definition here:
 * `fortDefinition` returns null for them.
 *
 * Sets are bitmasks, so graphs are limited to MAX_FORT_VERTICES vertices; the
 * search checks every subset of the vertices in order of size.
 */
import { makeGraph } from './graph'
import { getVariant, normalizeParams } from './variants'

export const MAX_FORT_VERTICES = 20

// Stop the search once this many minimal forts are found; the count is then
// a lower bound.
export const MAX_MINIMAL_FORTS = 20000

// Work allowed for the exact fort number before settling for the best
// packing found so far.
const FORT_NUMBER_NODE_BUDGET = 2000000

const ZERO_FORCING_FORT = 'No vertex outside F has exactly one neighbor in F.'

export const FORT_DEFINITIONS = Object.freeze({
  standard: {
    kind: 'zero-forcing',
    definition: ZERO_FORCING_FORT,
    test: 'meets',
    testText: 'A set is a zero forcing set exactly when it meets every fort.',
  },
  psd: {
    kind: 'psd',
    definition: 'No vertex outside F has exactly one neighbor in any one component of the subgraph induced by F.',
    test: 'meets',
    testText: 'A set is a PSD forcing set exactly when it meets every PSD fort.',
  },
  skew: {
    kind: 'skew',
    definition: 'No vertex of the graph, in F or not, has exactly one neighbor in F.',
    test: 'meets',
    testText: 'A set is a skew forcing set exactly when it meets every skew fort.',
  },
  looped: {
    kind: 'looped',
    definition: 'No vertex has exactly one vertex of F in its neighborhood, where a looped vertex counts itself as a neighbor.',
    test: 'meets',
    testText: 'A set is a looped forcing set exactly when it meets every looped fort.',
  },
  'k-forcing': {
    kind: 'k-forcing',
    definition: 'No vertex outside F has between 1 and k neighbors in F.',
    test: 'meets',
    testText: 'A set is a k-forcing set exactly when it meets every k-fort.',
  },
  'power-domination': {
    kind: 'zero-forcing',
    definition: ZERO_FORCING_FORT,
    test: 'neighborhood-meets',
    testText: 'Power domination uses the zero forcing forts: a set S is power dominating exactly when its closed neighborhood N[S] meets every fort.',
  },
  'fault-tolerant': {
    kind: 'zero-forcing',
    definition: ZERO_FORCING_FORT,
    test: 'meets-k-plus-one',
    testText: 'Fault-tolerant forcing uses the zero forcing forts: a set is fault tolerant for k faults exactly when it has at least k + 1 vertices in every fort.',
  },
})

export const fortDefinition = variantId => {
  getVariant(variantId)
  return FORT_DEFINITIONS[variantId] || null
}

const noop = () => {}

const isSingleBit = x => x !== 0 && (x & (x - 1)) === 0

const popcount = x => {
  let count = 0
  let y = x
  while (y !== 0) {
    y &= y - 1
    count += 1
  }
  return count
}

const maskToVertices = mask => {
  const out = []
  for (let v = 0; mask >>> v !== 0; v += 1) if (mask & (1 << v)) out.push(v)
  return out
}

const neighborMasks = graph => Array.from({ length: graph.n }, (_, v) => {
  let mask = 0
  for (const w of graph.nbrs[v]) mask |= 1 << w
  return mask
})

// Components of the subgraph induced by F, as bitmasks.
const componentMasks = (nbr, F) => {
  const components = []
  let left = F
  while (left !== 0) {
    let component = left & -left
    let frontier = component
    while (frontier !== 0) {
      const v = 31 - Math.clz32(frontier & -frontier)
      frontier &= frontier - 1
      const added = nbr[v] & F & ~component
      component |= added
      frontier |= added
    }
    components.push(component)
    left &= ~component
  }
  return components
}

// Returns isFort(F) for a nonempty bitmask F.
const makeFortTest = (kind, graph, params) => {
  const { n } = graph
  const nbr = neighborMasks(graph)
  switch (kind) {
    case 'zero-forcing':
      return F => {
        for (let v = 0; v < n; v += 1) {
          if (!(F & (1 << v)) && isSingleBit(nbr[v] & F)) return false
        }
        return true
      }
    case 'skew':
      return F => {
        for (let v = 0; v < n; v += 1) if (isSingleBit(nbr[v] & F)) return false
        return true
      }
    case 'looped': {
      const hood = nbr.slice()
      for (const v of params.loopedVertices || []) if (v >= 0 && v < n) hood[v] |= 1 << v
      return F => {
        for (let v = 0; v < n; v += 1) if (isSingleBit(hood[v] & F)) return false
        return true
      }
    }
    case 'k-forcing': {
      const { k } = params
      return F => {
        for (let v = 0; v < n; v += 1) {
          if (F & (1 << v)) continue
          const count = popcount(nbr[v] & F)
          if (count >= 1 && count <= k) return false
        }
        return true
      }
    }
    case 'psd':
      return F => {
        const components = componentMasks(nbr, F)
        for (let v = 0; v < n; v += 1) {
          if (F & (1 << v)) continue
          const hit = nbr[v] & F
          if (hit === 0) continue
          for (const component of components) if (isSingleBit(hit & component)) return false
        }
        return true
      }
    default:
      throw new Error(`Unknown fort kind: ${ kind }`)
  }
}

// Next bitmask with the same number of bits (Gosper's hack), or 0 when past
// the top of an n-bit range.
const nextSameSize = (mask, limit) => {
  const low = mask & -mask
  const ripple = mask + low
  const next = (((ripple ^ mask) >>> 2) / low) | ripple
  return next < limit && ripple !== 0 ? next : 0
}

// Every minimal fort, smallest first, as bitmasks.
const minimalFortMasks = (n, isFort, poll) => {
  const limit = 2 ** n
  const minimal = []
  let complete = true
  let checked = 0
  for (let size = 1; size <= n && complete; size += 1) {
    const smaller = minimal.length
    for (let F = (1 << size) - 1; F !== 0; F = size === n ? 0 : nextSameSize(F, limit)) {
      checked += 1
      if ((checked & 4095) === 0) poll()
      if (!isFort(F)) continue
      let containsSmaller = false
      for (let i = 0; i < smaller; i += 1) {
        if ((minimal[i] & F) === minimal[i]) {
          containsSmaller = true
          break
        }
      }
      if (containsSmaller) continue
      minimal.push(F)
      if (minimal.length >= MAX_MINIMAL_FORTS) {
        complete = false
        break
      }
    }
  }
  return { minimal, complete }
}

// Most pairwise disjoint sets among `masks` (minimal forts are enough: every
// fort contains one). Exact unless the node budget runs out.
export const maximumDisjointPacking = (masks, poll = noop, budget = FORT_NUMBER_NODE_BUDGET) => {
  const sorted = [...masks].sort((a, b) => popcount(a) - popcount(b))
  const sizes = sorted.map(popcount)
  let best = []
  let nodes = 0
  let exact = true
  const chosen = []

  const search = (start, used, free) => {
    nodes += 1
    if ((nodes & 4095) === 0) poll()
    if (nodes > budget) {
      exact = false
      return
    }
    if (chosen.length > best.length) best = chosen.slice()
    for (let i = start; i < sorted.length; i += 1) {
      // Every later set has at least sizes[i] vertices.
      if (chosen.length + Math.floor(free / sizes[i]) <= best.length) return
      if (sorted[i] & used) continue
      chosen.push(sorted[i])
      search(i + 1, used | sorted[i], free - sizes[i])
      chosen.pop()
      if (!exact) return
    }
  }

  const allVertices = masks.reduce((acc, mask) => acc | mask, 0)
  search(0, 0, popcount(allVertices))
  return { packing: best, exact }
}

/**
 * Minimal forts and the fort number of `rows` for a variant, or a result
 * with `defined: false` for a variant without forts.
 *
 * Result: { defined, variant, definition, test, testText, forts (vertex
 * arrays, smallest first), count, complete, fortNumber, fortNumberExact,
 * disjointForts, lowerBound }. `lowerBound` is the bound the fort number
 * gives on the variant's forcing number, or null when it gives none.
 */
export const findMinimalForts = (rows, variantId, rawParams = {}, { poll = noop } = {}) => {
  const definition = fortDefinition(variantId)
  if (!definition) {
    return { defined: false, variant: variantId }
  }
  const params = normalizeParams(variantId, rawParams)
  const graph = makeGraph(rows)
  if (graph.n > MAX_FORT_VERTICES) {
    throw new Error(`Forts are computed for graphs on at most ${ MAX_FORT_VERTICES } vertices; this graph has ${ graph.n }.`)
  }
  const isFort = makeFortTest(definition.kind, graph, params)
  const { minimal, complete } = minimalFortMasks(graph.n, isFort, poll)
  const { packing, exact } = maximumDisjointPacking(minimal, poll)
  const fortNumber = packing.length

  let lowerBound = null
  if (definition.test === 'meets') lowerBound = fortNumber
  if (definition.test === 'meets-k-plus-one') lowerBound = fortNumber * (params.faults + 1)

  return {
    defined: true,
    variant: variantId,
    params,
    definition: definition.definition,
    test: definition.test,
    testText: definition.testText,
    forts: minimal.map(maskToVertices),
    count: minimal.length,
    complete,
    fortNumber,
    fortNumberExact: exact && complete,
    disjointForts: packing.map(maskToVertices),
    lowerBound,
  }
}

// Whether S passes the variant's fort test against `forts` (vertex arrays).
// Used by the tests to check forts against the forcing rules directly.
export const passesFortTest = (rows, variantId, rawParams, set, forts) => {
  const definition = fortDefinition(variantId)
  const params = normalizeParams(variantId, rawParams)
  const members = new Set(set)
  if (definition.test === 'neighborhood-meets') {
    const graph = makeGraph(rows)
    for (const v of set) for (const w of graph.nbrs[v]) members.add(w)
  }
  const needed = definition.test === 'meets-k-plus-one' ? params.faults + 1 : 1
  if (definition.test === 'meets-k-plus-one' && set.length < params.faults) return false
  return forts.every(fort => fort.filter(v => members.has(v)).length >= needed)
}
