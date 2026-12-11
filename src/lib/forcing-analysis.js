/**
 * forcing-analysis.js - the on-demand Analysis panel computations, run in
 * src/lib/forcing-analysis-worker.js.
 *
 * Forcing numbers and minimum forcing sets come from the variant engine in
 * src/lib/engine; maximum nullity comes from a lookup table.
 */
import { clampParameter } from './forcing'
import { parseGraph6 } from './graph6'
import { minRankByGraph6 } from './max-nullity-data'
import { toPlainAdjacencyRows } from './matrix-utils'
import { MAX_DISPLAYED_MINIMUM_SETS, NUMBER_VARIANTS, SET_VARIANTS } from './forcing-analysis-shared'
import { findMinimumForcingSets, forcingNumber, getVariant } from './engine/index'

export class CancellationError extends Error {
  constructor(message = 'Computation cancelled') {
    super(message)
    this.name = 'CancellationError'
  }
}

const normalizeNumericParameter = value => Number(clampParameter(value, 1).toFixed(6))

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

export const computeNumberResult = ({
  adjacencyData: rawAdjacencyData,
  graph6String,
  variant,
  alpha = 1,
  beta = 1,
  checkCancelled = () => false,
}) => {
  const adjacencyData = toPlainAdjacencyRows(rawAdjacencyData)
  const poll = createWorkPoller(checkCancelled)
  const nodeCount = adjacencyData.length

  if (variant === NUMBER_VARIANTS.FAULT_TOLERANT) {
    return {
      variant,
      label: 'Fault-tolerant forcing number',
      value: forcingNumber(adjacencyData, 'fault-tolerant', { faults: 1 }, { poll }),
    }
  }

  if (variant === NUMBER_VARIANTS.PROPORTIONAL) {
    const normalizedAlpha = normalizeNumericParameter(alpha)
    const normalizedBeta = normalizeNumericParameter(beta)
    return {
      variant,
      alpha: normalizedAlpha,
      beta: normalizedBeta,
      label: 'Transmission forcing number',
      value: forcingNumber(adjacencyData, 'transmission', { alpha: normalizedAlpha, beta: normalizedBeta }, { poll }),
    }
  }

  if (variant === NUMBER_VARIANTS.MAXIMUM_NULLITY) {
    const lookupKey = nodeCount <= 8 ? findMinimumRankLookupKey(adjacencyData) : graph6String
    if (!(lookupKey in minRankByGraph6)) {
      throw new Error('Maximum-nullity lookup is unavailable for this graph. This app currently uses the exact graph6 lookup from hunnellm/maximum-nullity for graphs on at most 8 vertices.')
    }
    return {
      variant,
      label: 'Maximum nullity',
      value: nodeCount - minRankByGraph6[lookupKey],
    }
  }

  throw new Error(`Unsupported number variant: ${variant}`)
}

const SET_VARIANT_ENGINE = {
  [SET_VARIANTS.STANDARD]: { id: 'standard', params: {}, label: 'Minimum forcing sets up to graph automorphism' },
  [SET_VARIANTS.PSD]: { id: 'psd', params: {}, label: 'Minimum PSD forcing sets up to graph automorphism' },
  [SET_VARIANTS.FAULT_TOLERANT]: { id: 'fault-tolerant', params: { faults: 1 }, label: 'Minimum fault-tolerant forcing sets up to graph automorphism' },
}

export const computeSetsResult = ({
  adjacencyData: rawAdjacencyData,
  variant,
  cap = MAX_DISPLAYED_MINIMUM_SETS,
  checkCancelled = () => false,
}) => {
  const engineVariant = SET_VARIANT_ENGINE[variant]
  if (!engineVariant) throw new Error(`Unsupported minimum-set variant: ${variant}`)

  const adjacencyData = toPlainAdjacencyRows(rawAdjacencyData)
  const poll = createWorkPoller(checkCancelled)
  const result = findMinimumForcingSets(adjacencyData, engineVariant.id, engineVariant.params, { poll })
  const representatives = result.orbits.map(orbit => orbit.representative)

  return {
    variant,
    label: engineVariant.label,
    number: result.number,
    sets: representatives.slice(0, Math.max(0, cap)),
    truncated: representatives.length > cap || result.truncated,
    orbitCount: result.orbits.length,
    totalSets: result.totalSets,
    automorphismGroupOrder: result.automorphismGroupOrder,
  }
}

/**
 * Full result for any variant in src/lib/engine/variants.js: every minimum
 * forcing set, grouped into orbits under the graph's automorphisms. Used by
 * the variant dropdown; see findMinimumForcingSets for the result shape.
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
  return findMinimumForcingSets(adjacencyData, variant, params, { poll, onProgress, maxStoredSets })
}
