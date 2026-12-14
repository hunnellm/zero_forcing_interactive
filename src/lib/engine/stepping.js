/**
 * stepping.js - what the step-through view needs from a forcing rule.
 *
 * The UI keeps one engine state for the coloring on screen. Editing the
 * coloring by hand starts a new process from that coloring (every colored
 * vertex counts as part of the initial set); Step applies one round of the
 * selected rule, or, for the sequential bounded chain rule, the one force
 * the user picks.
 */

import { findSequentialOrder } from './rules'
import { getRule, getVariant } from './variants'

const WEIGHTED = new Set(['transmission', 'bounded-chain-simultaneous', 'bounded-chain-sequential'])

export const startProcess = (graph, variantId, params, coloredVertices) => (
  getRule(variantId).init(graph, [...coloredVertices], params)
)

/**
 * The engine state to show for the coloring on screen. `stored` is the last
 * state the step-through view produced, as { key, state }, where key is
 * processKey(variantId, params) when it was made, or null after a hand edit.
 * States of different rules have different fields (weights, used edges, the
 * power domination flag), so a stored state is only reused under the same
 * variant and parameters; otherwise the process starts again from the
 * colored vertices. This also covers the render right after the variant
 * changes, before the stored state is cleared.
 */
export const processKey = (variantId, params) => `${ variantId }|${ JSON.stringify(params) }`

export const displayedState = (graph, variantId, params, stored, coloredVertices) => {
  if (stored && stored.key === processKey(variantId, params) && stored.state.colored.length === graph.n) {
    return stored.state
  }
  return startProcess(graph, variantId, params, [...coloredVertices].filter(v => v < graph.n))
}

export const stepProcess = (graph, variantId, params, state) => (
  getRule(variantId).applyRound(graph, state, params)
)

export const allowedForces = (graph, variantId, params, state) => (
  getRule(variantId).allowedForces(graph, state, params)
)

export const applyChosenForce = (graph, variantId, params, state, force) => (
  getRule(variantId).applyForce(graph, state, force, params)
)

export const coloredVerticesOf = state => {
  const out = new Set()
  for (let v = 0; v < state.colored.length; v += 1) if (state.colored[v]) out.add(v)
  return out
}

export const isFullyColored = state => state.colored.every(c => c === 1)

export const usesChosenForces = variantId => Boolean(getVariant(variantId).sequential)

// Per-vertex weights to show as labels, or null for unweighted rules.
// Bounded chain weights only mean something on colored vertices.
export const vertexWeights = (variantId, state) => {
  if (!WEIGHTED.has(variantId) || !state.weights) return null
  return Array.from(state.weights, (w, v) => (
    variantId === 'transmission' || state.colored[v] ? w : null
  ))
}

export const formatWeight = (variantId, weight) => {
  if (weight === null || weight === undefined) return ''
  return variantId === 'transmission' ? weight.toFixed(2) : `${ weight }`
}

/**
 * The forces to play from `state` so the process colors every vertex, for
 * the sequential bounded chain rule: one force per step, or null if no
 * order works. Other rules have only one way to play out, so this returns
 * null and Play repeats Step instead.
 */
export const completingOrder = (graph, variantId, params, state, poll) => (
  usesChosenForces(variantId) ? findSequentialOrder(graph, state, params, poll) : null
)
