/**
 * forcing-analysis.js - the on-demand Analysis panel computations, run in
 * src/lib/forcing-analysis-worker.js.
 *
 * Forcing numbers and minimum forcing sets come from the variant engine in
 * src/lib/engine; maximum nullity comes from a lookup table.
 */
import { parseGraph6 } from './graph6'
import { minRankByGraph6 } from './max-nullity-data'
import { toPlainAdjacencyRows } from './matrix-utils'
import { findMinimumForcingSets, getVariant, normalizeParams } from './engine/index'

export class CancellationError extends Error {
  constructor(message = 'Computation cancelled') {
    super(message)
    this.name = 'CancellationError'
  }
}

const createWorkPoller = checkCancelled => () => {
  if (checkCancelled()) {
    throw new CancellationError()
  }
}

// ---------------------------------------------------------------------------
// Maximum nullity lookup
// ---------------------------------------------------------------------------

const degreeSequence = adjacencyData => adjacencyData.map(row => row.reduce((sum, entry) => sum + entry, 0))

// Backtracking isomorphism test, only used to match a small graph (n <= 8)
// against the entries of the maximum-nullity table.
const areIsomorphic = (adjacencyA, adjacencyB) => {
  const n = adjacencyA.length
  if (n !== adjacencyB.length) return false
  const degreesA = degreeSequence(adjacencyA)
  const degreesB = degreeSequence(adjacencyB)
  const mapping = new Array(n).fill(-1)
  const used = new Array(n).fill(false)
  const order = [...Array(n).keys()].sort((left, right) => degreesB[right] - degreesB[left])

  const search = depth => {
    if (depth === n) return true
    const source = order[depth]
    for (let target = 0; target < n; target += 1) {
      if (used[target] || degreesA[source] !== degreesB[target]) continue
      let consistent = true
      for (let i = 0; i < depth && consistent; i += 1) {
        const mapped = order[i]
        if (adjacencyA[source][mapped] !== adjacencyB[target][mapping[mapped]]) consistent = false
      }
      if (!consistent) continue
      mapping[source] = target
      used[target] = true
      if (search(depth + 1)) return true
      mapping[source] = -1
      used[target] = false
    }
    return false
  }

  return search(0)
}

const minimumRankLookupCache = new Map()

const getMinimumRankLookupEntries = order => {
  if (minimumRankLookupCache.has(order)) {
    return minimumRankLookupCache.get(order)
  }

  const entries = Object.keys(minRankByGraph6)
    .map(key => ({ key, adjacencyData: parseGraph6(key) }))
    .filter(entry => entry.adjacencyData.length === order)
    .map(entry => ({
      ...entry,
      degreeKey: degreeSequence(entry.adjacencyData).slice().sort((left, right) => left - right).join(','),
    }))

  minimumRankLookupCache.set(order, entries)
  return entries
}

const findMinimumRankLookupKey = adjacencyData => {
  const degreeKey = degreeSequence(adjacencyData).slice().sort((left, right) => left - right).join(',')
  const candidate = getMinimumRankLookupEntries(adjacencyData.length)
    .filter(entry => entry.degreeKey === degreeKey)
    .find(entry => areIsomorphic(adjacencyData, entry.adjacencyData))
  return candidate ? candidate.key : null
}

// ---------------------------------------------------------------------------
// Results for the Analysis panel
// ---------------------------------------------------------------------------

export const MAXIMUM_NULLITY_MAX_VERTICES = 8

export const computeMaximumNullityResult = ({ adjacencyData: rawAdjacencyData, graph6String }) => {
  const adjacencyData = toPlainAdjacencyRows(rawAdjacencyData)
  const nodeCount = adjacencyData.length
  const lookupKey = nodeCount <= MAXIMUM_NULLITY_MAX_VERTICES ? findMinimumRankLookupKey(adjacencyData) : graph6String
  if (!(lookupKey in minRankByGraph6)) {
    throw new Error(`Maximum nullity is only available for connected graphs on at most ${ MAXIMUM_NULLITY_MAX_VERTICES } vertices (from the hunnellm/maximum-nullity table).`)
  }
  return {
    label: 'Maximum nullity',
    value: nodeCount - minRankByGraph6[lookupKey],
  }
}

/**
 * Every minimum forcing set for a variant in src/lib/engine/variants.js,
 * grouped into orbits under the graph's automorphisms. See
 * findMinimumForcingSets for the result shape.
 */
export const computeVariantResult = ({
  adjacencyData: rawAdjacencyData,
  variant,
  params = {},
  maxStoredSets,
  checkCancelled = () => false,
  onProgress,
}) => {
  getVariant(variant)
  const adjacencyData = toPlainAdjacencyRows(rawAdjacencyData)
  const poll = createWorkPoller(checkCancelled)
  return findMinimumForcingSets(adjacencyData, variant, normalizeParams(variant, params), { poll, onProgress, maxStoredSets })
}
