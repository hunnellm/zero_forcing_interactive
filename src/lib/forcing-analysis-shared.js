import { binomial } from './engine/minimum-sets'

export const COMPUTE_STATUS = {
  IDLE: 'idle',
  RUNNING: 'running',
  SUCCESS: 'success',
  ERROR: 'error',
  CANCELLED: 'cancelled',
}

// Operations of src/lib/forcing-analysis-worker.js.
export const COMPUTE_OPERATIONS = {
  VARIANT: 'variant',
  FORTS: 'forts',
  MAXIMUM_NULLITY: 'maximum-nullity',
}

// The advanced card: computations over loop configurations that run in
// src/workers/forcing.worker.js (see src/lib/forcing/compute-core.js).
export const ADVANCED_VARIANTS = Object.freeze({
  MAXIMUM_LOOPED: 'maximum-looped',
  FORT: 'fort',
  BLOCKING_SETS: 'blocking-sets',
})

export const normalizeAdvancedVariant = variant => (
  Object.values(ADVANCED_VARIANTS).includes(variant) ? variant : ADVANCED_VARIANTS.FORT
)

// compute-core.js stores vertex sets in 32-bit masks.
export const MAX_LOOP_VERTICES = 20

// Above this many vertices the minimum-set search asks before it starts,
// since it checks every subset of each size until one works.
export const LARGE_SEARCH_VERTICES = 24

// The most subsets the search may check at one size: C(n, floor(n/2)).
export const largestSubsetCount = n => binomial(n, Math.floor(n / 2))

const sortedVertices = vertices => (vertices ? [...vertices].sort((a, b) => a - b) : null)

// Parameters are sorted by key so equivalent settings give the same key.
export const createCacheKey = ({ graph6String, operation, variant, params, loopedVertices }) => JSON.stringify({
  graph6String,
  operation,
  variant: variant ?? null,
  params: params
    ? Object.keys(params).sort().map(key => [key, Array.isArray(params[key]) ? sortedVertices(params[key]) : params[key]])
    : null,
  loopedVertices: sortedVertices(loopedVertices),
})

export const isResultStale = (resultKey, currentKey) => Boolean(resultKey && currentKey && resultKey !== currentKey)

export const clampIndex = (index, total) => {
  if (total <= 0) return 0
  return Math.min(Math.max(index, 0), total - 1)
}

export const createOperationState = () => ({
  status: COMPUTE_STATUS.IDLE,
  result: null,
  resultKey: null,
  error: null,
  elapsedMs: 0,
  progress: null,
})
