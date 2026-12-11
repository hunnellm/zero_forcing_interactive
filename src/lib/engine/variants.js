/**
 * variants.js - the list of forcing variants offered in the app, with the
 * parameters each one takes. This is the single place to add a variant: give
 * it an entry here and a rule in rules.js.
 */

import { RULES } from './rules'

const integerParam = (key, label, { min, max = Infinity, defaultValue }) => ({
  key, label, kind: 'integer', min, max, default: defaultValue,
})

const realParam = (key, label, { min, max, defaultValue, step = 0.05 }) => ({
  key, label, kind: 'real', min, max, step, default: defaultValue,
})

export const VARIANTS = Object.freeze([
  {
    id: 'standard',
    label: 'Zero forcing',
    description: 'A colored vertex with exactly one white neighbor forces it.',
    params: [],
  },
  {
    id: 'psd',
    label: 'Positive semidefinite (PSD)',
    description: 'Remove the colored vertices; a colored vertex with exactly one white neighbor in a white component forces it.',
    params: [],
  },
  {
    id: 'skew',
    label: 'Skew zero forcing',
    description: 'Any vertex, colored or not, with exactly one white neighbor forces it.',
    params: [],
  },
  {
    id: 'looped',
    label: 'Looped zero forcing',
    description: 'Like skew forcing, but a vertex with a loop counts itself as a neighbor.',
    params: [{ key: 'loopedVertices', label: 'Looped vertices', kind: 'vertices', default: [] }],
  },
  {
    id: 'k-forcing',
    label: 'k-forcing',
    description: 'A colored vertex with at most k white neighbors forces all of them.',
    params: [integerParam('k', 'k', { min: 1, defaultValue: 2 })],
  },
  {
    id: 'power-domination',
    label: 'Power domination',
    description: 'Color the closed neighborhood of the set, then apply the zero forcing rule.',
    params: [],
  },
  {
    id: 'transmission',
    label: 'Transmission',
    description: 'Each forcing vertex sends alpha times its weight; a vertex is colored once its weight is at least beta.',
    params: [
      realParam('alpha', 'α', { min: 0, max: 1, defaultValue: 0.5 }),
      realParam('beta', 'β', { min: 0, max: 1, defaultValue: 0.5 }),
    ],
  },
  {
    id: 'fault-tolerant',
    label: 'Fault-tolerant zero forcing',
    description: 'Every subset left after removing k vertices is a zero forcing set.',
    params: [integerParam('faults', 'Faults (k)', { min: 1, defaultValue: 1 })],
  },
  {
    id: 'bounded-chain-simultaneous',
    label: 'Bounded chain, simultaneous',
    description: 'Forcing chains have at most r vertices; every active vertex forces at once each round.',
    params: [integerParam('r', 'r', { min: 1, defaultValue: 3 })],
  },
  {
    id: 'bounded-chain-sequential',
    label: 'Bounded chain, sequential',
    description: 'Forcing chains have at most r vertices; forces happen one at a time in any order.',
    params: [integerParam('r', 'r', { min: 1, defaultValue: 3 })],
    sequential: true,
  },
])

const VARIANTS_BY_ID = new Map(VARIANTS.map(variant => [variant.id, variant]))

export const getVariant = id => {
  const variant = VARIANTS_BY_ID.get(id)
  if (!variant) throw new Error(`Unsupported forcing variant: ${ id }`)
  return variant
}

export const getRule = id => {
  getVariant(id)
  return RULES[id]
}

// Fills in defaults and clamps every parameter to its allowed range, so a
// stale or hand-edited value (localStorage, URL) can't reach the rules.
export const normalizeParams = (id, params = {}) => {
  const variant = getVariant(id)
  const out = {}
  for (const param of variant.params) {
    const raw = params[param.key]
    if (param.kind === 'vertices') {
      out[param.key] = [...new Set([...(raw || [])].map(Number).filter(Number.isInteger))].sort((a, b) => a - b)
      continue
    }
    let value = Number(raw)
    if (raw === undefined || raw === null || raw === '' || Number.isNaN(value)) value = param.default
    if (param.kind === 'integer') value = Math.round(value)
    out[param.key] = Math.min(param.max, Math.max(param.min, value))
  }
  return out
}
