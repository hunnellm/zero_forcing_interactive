/**
 * minimum-sets.js - finds every minimum forcing set of a graph for a chosen
 * variant, and groups them into orbits under the graph's automorphisms.
 *
 * The search checks all subsets of size 0, 1, 2, ... and stops at the first
 * size with a forcing set, after checking that whole size. It is synchronous;
 * call it from a Web Worker. `poll` is called often (throw from it to cancel)
 * and `onProgress` is called every few thousand subsets.
 */

import { makeGraph } from './graph'
import { getRule, getVariant, normalizeParams } from './variants'
import { kForcingClosure, countColored } from './rules'
import { automorphismGroup, orbitIndices } from './automorphisms'

const noop = () => {}

// Stop storing sets past this many; the count keeps going.
export const DEFAULT_MAX_STORED_SETS = 100000

const PROGRESS_EVERY = 4096

export const binomial = (n, k) => {
  if (k < 0 || k > n) return 0
  let result = 1
  for (let i = 1; i <= Math.min(k, n - k); i += 1) result = (result * (n - i + 1)) / i
  return Math.round(result)
}

// Visits every k-subset of {0..n-1} in lexicographic order. `visit` gets a
// reused Int32Array; copy it to keep it.
const forEachCombination = (n, k, visit) => {
  const combo = Int32Array.from({ length: k }, (_, i) => i)
  if (k > n) return
  for (;;) {
    visit(combo)
    let i = k - 1
    while (i >= 0 && combo[i] === n - k + i) i -= 1
    if (i < 0) return
    combo[i] += 1
    for (let j = i + 1; j < k; j += 1) combo[j] = combo[j - 1] + 1
  }
}

const zeroForcingNumber = (graph, poll) => {
  for (let size = 0; size <= graph.n; size += 1) {
    let found = false
    forEachCombination(graph.n, size, combo => {
      if (found) return
      poll()
      if (countColored(kForcingClosure(graph, combo, 1, poll)) === graph.n) found = true
    })
    if (found) return size
  }
  return graph.n
}

// Sizes below this can't hold a forcing set, so the search skips them.
//  - Transmission and bounded chain forcing sets are zero forcing sets, so
//    they have at least Z(G) vertices.
//  - Each bounded chain covers at most r vertices, so at least n / r chains
//    (and so initial vertices) are needed.
//  - A fault-tolerant set with k faults has at least Z(G) + k vertices.
const lowerBound = (graph, variantId, params, poll) => {
  const { n } = graph
  if (n === 0) return 0
  switch (variantId) {
    case 'fault-tolerant':
      return Math.min(n, zeroForcingNumber(graph, poll) + params.faults)
    case 'transmission':
      return zeroForcingNumber(graph, poll)
    case 'bounded-chain-simultaneous':
    case 'bounded-chain-sequential':
      return Math.max(zeroForcingNumber(graph, poll), Math.ceil(n / params.r))
    default:
      return 0
  }
}

const vertexColorsFor = (graph, variantId, params) => {
  if (variantId !== 'looped') return undefined
  const colors = new Int32Array(graph.n)
  for (const v of params.loopedVertices) if (v < graph.n) colors[v] = 1
  return colors
}

/**
 * @param {Array<ArrayLike<number>>} adjacencyRows
 * @param {string} variantId one of VARIANTS[].id
 * @param {object} params variant parameters (normalized here)
 * @returns {{
 *   variant: string, params: object, number: number|null,
 *   totalSets: number, truncated: boolean,
 *   sets: number[][], orbitOfSet: number[],
 *   orbits: { representative: number[], size: number }[],
 *   automorphismGroupOrder: string, automorphismsComplete: boolean,
 * }}
 *   `number` is null when no set of vertices qualifies (for example
 *   fault-tolerant forcing with more faults than the graph can absorb).
 *   `sets` is sorted, `orbitOfSet[i]` is the orbit of `sets[i]`, and
 *   `orbits` is sorted by representative (each orbit's smallest set).
 */
export const findMinimumForcingSets = (adjacencyRows, variantId, rawParams = {}, {
  poll = noop,
  onProgress = noop,
  maxStoredSets = DEFAULT_MAX_STORED_SETS,
  graph: prebuiltGraph,
} = {}) => {
  getVariant(variantId)
  const graph = prebuiltGraph || makeGraph(adjacencyRows)
  const params = normalizeParams(variantId, rawParams)
  const rule = getRule(variantId)
  const { n } = graph

  let number = null
  let totalSets = 0
  const sets = []

  for (let size = lowerBound(graph, variantId, params, poll); size <= n; size += 1) {
    const total = binomial(n, size)
    let checked = 0
    onProgress({ size, checked, total, found: 0 })
    forEachCombination(n, size, combo => {
      poll()
      checked += 1
      if (checked % PROGRESS_EVERY === 0) onProgress({ size, checked, total, found: totalSets })
      if (!rule.isForcingSet(graph, combo, params, poll)) return
      totalSets += 1
      if (sets.length < maxStoredSets) sets.push(Array.from(combo))
    })
    if (totalSets > 0) {
      number = size
      onProgress({ size, checked, total, found: totalSets })
      break
    }
  }

  const truncated = totalSets > sets.length
  const group = automorphismGroup(graph, { vertexColors: vertexColorsFor(graph, variantId, params), poll })
  const orbitOfSet = Array.from(orbitIndices(sets, group.generators, poll))
  const orbits = []
  sets.forEach((set, i) => {
    const o = orbitOfSet[i]
    if (!orbits[o]) orbits[o] = { representative: set, size: 0 }
    orbits[o].size += 1
  })
  // Sets come out of the search in lexicographic order and orbits are
  // numbered by first appearance, so each orbit's representative is its
  // smallest member and `orbits` is already sorted by representative.

  return {
    variant: variantId,
    params,
    number,
    totalSets,
    truncated,
    sets,
    orbitOfSet,
    orbits,
    generators: group.generators.map(g => Array.from(g)),
    automorphismGroupOrder: group.order.toString(),
    automorphismsComplete: group.complete,
  }
}

// Just the number: stops at the first forcing set found.
export const forcingNumber = (adjacencyRows, variantId, rawParams = {}, { poll = noop } = {}) => {
  const graph = makeGraph(adjacencyRows)
  const params = normalizeParams(variantId, rawParams)
  const rule = getRule(variantId)
  for (let size = lowerBound(graph, variantId, params, poll); size <= graph.n; size += 1) {
    let found = false
    forEachCombination(graph.n, size, combo => {
      if (found) return
      poll()
      if (rule.isForcingSet(graph, combo, params, poll)) found = true
    })
    if (found) return size
  }
  return null
}
