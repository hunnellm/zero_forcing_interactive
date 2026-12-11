/**
 * rules.js - the color change rule behind each forcing variant.
 *
 * Every rule exposes the same small interface so the minimum-set search,
 * the step-through view and the tests can treat variants uniformly:
 *
 *   init(graph, initialSet, params)        -> state
 *   allowedForces(graph, state, params)    -> [[from, to], ...]
 *   applyRound(graph, state, params)       -> { forces, state }
 *   isForcingSet(graph, initialSet, params, poll) -> boolean
 *
 * `state.colored` is a Uint8Array (1 = colored). Weighted rules also carry
 * `state.weights`. `applyRound` performs one round of the rule (all forces
 * that are allowed at the start of the round happen together); for the
 * sequential bounded chain rule it performs a single force (the first
 * allowed one) and the UI is expected to let the user pick instead, via
 * `applyForce`.
 *
 * `poll` is called inside long loops so a caller can cancel by throwing.
 */

import { inducedComponents } from './graph'

const noop = () => {}

const coloredFromSet = (n, initialSet) => {
  const colored = new Uint8Array(n)
  for (const v of initialSet) colored[v] = 1
  return colored
}

const countColored = colored => {
  let count = 0
  for (let i = 0; i < colored.length; i += 1) count += colored[i]
  return count
}

const allColored = colored => countColored(colored) === colored.length

const whiteNeighbors = (graph, colored, u) => {
  const out = []
  const list = graph.nbrs[u]
  for (let i = 0; i < list.length; i += 1) {
    if (!colored[list[i]]) out.push(list[i])
  }
  return out
}

const whiteCounts = (graph, colored) => {
  const { n, nbrs } = graph
  const counts = new Int32Array(n)
  for (let v = 0; v < n; v += 1) {
    const list = nbrs[v]
    let count = 0
    for (let i = 0; i < list.length; i += 1) if (!colored[list[i]]) count += 1
    counts[v] = count
  }
  return counts
}

// Applies a list of [from, to] forces to a copy of `colored`.
const colorTargets = (colored, forces) => {
  const next = colored.slice()
  for (const [, to] of forces) next[to] = 1
  return next
}

// Generic "apply every allowed force each round" closure, used by the rules
// that have no faster dedicated closure.
const roundClosure = (rule, graph, initialSet, params, poll) => {
  let state = rule.init(graph, initialSet, params)
  for (;;) {
    poll()
    const { forces, state: next } = rule.applyRound(graph, state, params)
    if (forces.length === 0) return next
    state = next
  }
}

// ---------------------------------------------------------------------------
// Zero forcing family (unweighted)
// ---------------------------------------------------------------------------

// Standard rule: a colored vertex with exactly one white neighbor forces it.
// Generalised to k-forcing: a colored vertex with between 1 and k white
// neighbors forces all of them.
const kForcingAllowed = (graph, colored, k) => {
  const forces = []
  for (let u = 0; u < graph.n; u += 1) {
    if (!colored[u]) continue
    const white = whiteNeighbors(graph, colored, u)
    if (white.length >= 1 && white.length <= k) {
      for (const x of white) forces.push([u, x])
    }
  }
  return forces
}

// Queue-based closure in O(n + m) for the k-forcing rule (k = 1 is standard
// zero forcing).
export const kForcingClosure = (graph, initialSet, k = 1, poll = noop) => {
  const { n, nbrs } = graph
  const colored = coloredFromSet(n, initialSet)
  const counts = whiteCounts(graph, colored)
  const queue = []
  for (let v = 0; v < n; v += 1) {
    if (colored[v] && counts[v] >= 1 && counts[v] <= k) queue.push(v)
  }
  const colorVertex = x => {
    colored[x] = 1
    const list = nbrs[x]
    for (let i = 0; i < list.length; i += 1) {
      const w = list[i]
      counts[w] -= 1
      if (colored[w] && counts[w] >= 1 && counts[w] <= k) queue.push(w)
    }
    if (counts[x] >= 1 && counts[x] <= k) queue.push(x)
  }
  while (queue.length > 0) {
    poll()
    const u = queue.pop()
    if (counts[u] < 1 || counts[u] > k) continue
    for (const x of whiteNeighbors(graph, colored, u)) colorVertex(x)
  }
  return colored
}

const makeUnweightedRule = ({ allowed, closure }) => ({
  init: (graph, initialSet) => ({ colored: coloredFromSet(graph.n, initialSet) }),
  allowedForces: (graph, state, params) => allowed(graph, state.colored, params),
  applyRound(graph, state, params) {
    const forces = allowed(graph, state.colored, params)
    return { forces, state: { ...state, colored: colorTargets(state.colored, forces) } }
  },
  applyForce: (graph, state, force) => ({ ...state, colored: colorTargets(state.colored, [force]) }),
  isForcingSet: (graph, initialSet, params, poll = noop) => allColored(closure(graph, initialSet, params, poll)),
})

const standard = makeUnweightedRule({
  allowed: (graph, colored) => kForcingAllowed(graph, colored, 1),
  closure: (graph, initialSet, params, poll) => kForcingClosure(graph, initialSet, 1, poll),
})

const kForcing = makeUnweightedRule({
  allowed: (graph, colored, params) => kForcingAllowed(graph, colored, params.k),
  closure: (graph, initialSet, params, poll) => kForcingClosure(graph, initialSet, params.k, poll),
})

// Looped rule (also gives skew forcing when no vertex has a loop): any
// vertex, colored or not, whose neighborhood in the looped graph contains
// exactly one white vertex forces that vertex. A looped vertex counts
// itself as a neighbor, so a white looped vertex whose neighbors are all
// colored forces itself.
const loopedAllowed = (graph, colored, loops) => {
  const forces = []
  for (let u = 0; u < graph.n; u += 1) {
    const white = whiteNeighbors(graph, colored, u)
    if (loops[u] && !colored[u]) white.push(u)
    if (white.length === 1) forces.push([u, white[0]])
  }
  return forces
}

export const loopedClosure = (graph, initialSet, loops, poll = noop) => {
  const { n, nbrs } = graph
  const colored = coloredFromSet(n, initialSet)
  const counts = whiteCounts(graph, colored)
  const hood = v => counts[v] + (loops[v] && !colored[v] ? 1 : 0)
  const queue = []
  for (let v = 0; v < n; v += 1) if (hood(v) === 1) queue.push(v)
  while (queue.length > 0) {
    poll()
    const u = queue.pop()
    if (hood(u) !== 1) continue
    const white = whiteNeighbors(graph, colored, u)
    const x = white.length === 1 ? white[0] : u
    colored[x] = 1
    const list = nbrs[x]
    for (let i = 0; i < list.length; i += 1) {
      const w = list[i]
      counts[w] -= 1
      if (hood(w) === 1) queue.push(w)
    }
    if (hood(x) === 1) queue.push(x)
  }
  return colored
}

const loopsFromParams = (graph, params) => {
  const loops = new Uint8Array(graph.n)
  for (const v of (params.loopedVertices || [])) {
    if (v >= 0 && v < graph.n) loops[v] = 1
  }
  return loops
}

const looped = makeUnweightedRule({
  allowed: (graph, colored, params) => loopedAllowed(graph, colored, loopsFromParams(graph, params)),
  closure: (graph, initialSet, params, poll) => loopedClosure(graph, initialSet, loopsFromParams(graph, params), poll),
})

const skew = makeUnweightedRule({
  allowed: (graph, colored) => loopedAllowed(graph, colored, new Uint8Array(graph.n)),
  closure: (graph, initialSet, params, poll) => loopedClosure(graph, initialSet, new Uint8Array(graph.n), poll),
})

// PSD rule: remove the colored vertices and split the white vertices into
// the components W_1, ..., W_k of what is left. A colored vertex with exactly
// one white neighbor inside some W_i forces that neighbor.
const psdAllowed = (graph, colored) => {
  const white = colored.map(c => (c ? 0 : 1))
  const { component, count } = inducedComponents(graph, white)
  const forces = []
  const seenCount = new Int32Array(count)
  const seenTarget = new Int32Array(count)
  const touched = []
  for (let u = 0; u < graph.n; u += 1) {
    if (!colored[u]) continue
    const list = graph.nbrs[u]
    for (let i = 0; i < list.length; i += 1) {
      const x = list[i]
      if (colored[x]) continue
      const c = component[x]
      if (seenCount[c] === 0) touched.push(c)
      seenCount[c] += 1
      seenTarget[c] = x
    }
    for (const c of touched) {
      if (seenCount[c] === 1) forces.push([u, seenTarget[c]])
      seenCount[c] = 0
    }
    touched.length = 0
  }
  return forces
}

const psd = makeUnweightedRule({
  allowed: psdAllowed,
  closure: (graph, initialSet, params, poll) => roundClosure(psd, graph, initialSet, params, poll).colored,
})

// Power domination: the first round colors the closed neighborhood of the
// initial set, then the standard zero forcing rule applies.
const powerDomination = {
  init: (graph, initialSet) => ({ colored: coloredFromSet(graph.n, initialSet), dominated: false }),
  allowedForces(graph, state) {
    if (state.dominated) return kForcingAllowed(graph, state.colored, 1)
    const forces = []
    const claimed = new Uint8Array(graph.n)
    for (let u = 0; u < graph.n; u += 1) {
      if (!state.colored[u]) continue
      for (const x of whiteNeighbors(graph, state.colored, u)) {
        if (claimed[x]) continue
        claimed[x] = 1
        forces.push([u, x])
      }
    }
    return forces
  },
  applyRound(graph, state) {
    const forces = powerDomination.allowedForces(graph, state)
    if (!state.dominated) {
      // The domination round always happens, even when it colors nothing,
      // so the zero forcing rounds can start after it.
      return { forces, state: { colored: colorTargets(state.colored, forces), dominated: true } }
    }
    return { forces, state: { ...state, colored: colorTargets(state.colored, forces) } }
  },
  applyForce: (graph, state, force) => ({ ...state, colored: colorTargets(state.colored, [force]) }),
  isForcingSet(graph, initialSet, params, poll = noop) {
    const dominated = new Set(initialSet)
    for (const u of initialSet) for (const x of graph.nbrs[u]) dominated.add(x)
    return allColored(kForcingClosure(graph, dominated, 1, poll))
  },
}

// Fault-tolerant zero forcing with `faults` faults: a set B is a forcing set
// when every subset of B with |B| - faults vertices is a (standard) zero
// forcing set. Stepping through it uses the standard rule.
const forEachSubsetOfSize = (items, size, visit) => {
  const indices = Array.from({ length: size }, (_, i) => i)
  if (size > items.length) return
  for (;;) {
    if (visit(indices.map(i => items[i])) === false) return
    let i = size - 1
    while (i >= 0 && indices[i] === items.length - size + i) i -= 1
    if (i < 0) return
    indices[i] += 1
    for (let j = i + 1; j < size; j += 1) indices[j] = indices[j - 1] + 1
  }
}

const faultTolerant = {
  ...standard,
  isForcingSet(graph, initialSet, params, poll = noop) {
    const set = [...initialSet]
    const keep = set.length - params.faults
    if (keep < 0) return false
    let ok = true
    forEachSubsetOfSize(set, keep, subset => {
      poll()
      if (!allColored(kForcingClosure(graph, subset, 1, poll))) {
        ok = false
        return false
      }
      return true
    })
    return ok
  },
}

// ---------------------------------------------------------------------------
// Transmission (proportional) forcing, matching hunnellm/ProportionalZeroForcing
// ---------------------------------------------------------------------------
//
// Initially colored vertices have weight 1 and the rest weight 0. Each round,
// every colored vertex u with exactly one uncolored neighbor x (counted at the
// start of the round) sends alpha * weight(u) to x, once per pair (u, x).
// A vertex becomes colored once its weight is at least beta; it keeps every
// transmission it received in that round.
// Same rounds as transmission.applyRound, done in place for speed.
const transmissionClosureWeights = (graph, initialSet, { alpha, beta }, poll) => {
  const { n, nbrs } = graph
  const colored = coloredFromSet(n, initialSet)
  const weights = Float64Array.from(colored)
  const used = new Uint8Array(n * n)
  const senders = []
  const receivers = []
  for (;;) {
    poll()
    senders.length = 0
    receivers.length = 0
    for (let u = 0; u < n; u += 1) {
      if (!colored[u]) continue
      let target = -1
      let white = 0
      const list = nbrs[u]
      for (let i = 0; i < list.length && white < 2; i += 1) {
        if (!colored[list[i]]) {
          white += 1
          target = list[i]
        }
      }
      if (white === 1 && !used[u * n + target]) {
        senders.push(u)
        receivers.push(target)
      }
    }
    if (senders.length === 0) return weights
    // All transmissions of a round use the weights from the start of the
    // round; senders are colored, so their weights don't change this round.
    for (let i = 0; i < senders.length; i += 1) {
      used[senders[i] * n + receivers[i]] = 1
      weights[receivers[i]] += alpha * weights[senders[i]]
    }
    for (let i = 0; i < receivers.length; i += 1) {
      if (weights[receivers[i]] >= beta) colored[receivers[i]] = 1
    }
  }
}

const transmission = {
  init(graph, initialSet) {
    const colored = coloredFromSet(graph.n, initialSet)
    return {
      colored,
      weights: Float64Array.from(colored),
      used: new Uint8Array(graph.n * graph.n),
    }
  },
  allowedForces(graph, state) {
    const forces = []
    for (let u = 0; u < graph.n; u += 1) {
      if (!state.colored[u]) continue
      const white = whiteNeighbors(graph, state.colored, u)
      if (white.length === 1 && !state.used[u * graph.n + white[0]]) forces.push([u, white[0]])
    }
    return forces
  },
  applyRound(graph, state, params) {
    const forces = transmission.allowedForces(graph, state)
    const weights = state.weights.slice()
    const used = state.used.slice()
    const colored = state.colored.slice()
    for (const [u, x] of forces) {
      used[u * graph.n + x] = 1
      weights[x] += params.alpha * state.weights[u]
    }
    for (const [, x] of forces) {
      if (weights[x] >= params.beta) colored[x] = 1
    }
    return { forces, state: { colored, weights, used } }
  },
  applyForce(graph, state, [u, x], params) {
    const weights = state.weights.slice()
    const used = state.used.slice()
    const colored = state.colored.slice()
    used[u * graph.n + x] = 1
    weights[x] += params.alpha * state.weights[u]
    if (weights[x] >= params.beta) colored[x] = 1
    return { colored, weights, used }
  },
  isForcingSet(graph, initialSet, params, poll = noop) {
    // Every transmission that colors a vertex is a zero forcing force, so a
    // set that isn't a zero forcing set can't succeed here either.
    if (!allColored(kForcingClosure(graph, initialSet, 1, poll))) return false
    return transmissionClosureWeights(graph, initialSet, params, poll).every(w => w >= params.beta)
  },
}

// ---------------------------------------------------------------------------
// Bounded chain forcing (Hunnell et al., "(k, r) forcing", Bounded Chains)
// ---------------------------------------------------------------------------
//
// Every vertex of B starts with weight r. A colored vertex u may force its
// only white neighbor x when weight(u) >= 2, and x gets weight(u) - 1, so no
// forcing chain has more than r vertices. Weights of colored vertices never
// change.

const boundedActive = (graph, state) => {
  // For each white vertex, the largest weight it can receive right now and a
  // vertex that gives it that weight.
  const best = new Int32Array(graph.n)
  const from = new Int32Array(graph.n).fill(-1)
  for (let u = 0; u < graph.n; u += 1) {
    if (!state.colored[u] || state.weights[u] < 2) continue
    const white = whiteNeighbors(graph, state.colored, u)
    if (white.length !== 1) continue
    const x = white[0]
    if (state.weights[u] - 1 > best[x]) {
      best[x] = state.weights[u] - 1
      from[x] = u
    }
  }
  return { best, from }
}

const boundedInit = (graph, initialSet, params) => {
  const colored = coloredFromSet(graph.n, initialSet)
  const weights = new Int32Array(graph.n)
  for (let v = 0; v < graph.n; v += 1) if (colored[v]) weights[v] = params.r
  return { colored, weights }
}

const boundedAllowed = (graph, state) => {
  const forces = []
  for (let u = 0; u < graph.n; u += 1) {
    if (!state.colored[u] || state.weights[u] < 2) continue
    const white = whiteNeighbors(graph, state.colored, u)
    if (white.length === 1) forces.push([u, white[0]])
  }
  return forces
}

const boundedApplyForce = (graph, state, [u, x]) => {
  const colored = state.colored.slice()
  const weights = state.weights.slice()
  colored[x] = 1
  weights[x] = state.weights[u] - 1
  return { colored, weights }
}

// Simultaneous rule (Z^r): each round every active vertex acts at once, and a
// white vertex forced by several active neighbors takes the largest weight.
const boundedChainSimultaneous = {
  init: boundedInit,
  allowedForces: boundedAllowed,
  applyRound(graph, state) {
    const forces = boundedAllowed(graph, state)
    const colored = state.colored.slice()
    const weights = state.weights.slice()
    for (const [u, x] of forces) {
      colored[x] = 1
      weights[x] = Math.max(weights[x], state.weights[u] - 1)
    }
    return { forces, state: { colored, weights } }
  },
  applyForce: boundedApplyForce,
  isForcingSet: (graph, initialSet, params, poll = noop) => (
    allColored(kForcingClosure(graph, initialSet, 1, poll))
    && allColored(roundClosure(boundedChainSimultaneous, graph, initialSet, params, poll).colored)
  ),
}

// Sequential rule (Z^r_*): B is a forcing set when SOME order of allowed
// forces, one at a time, colors every vertex. Decided by a depth-first search
// over states with three reductions:
//   1. A white vertex is only ever forced by a neighbor giving it the largest
//      weight currently available (more weight never hurts).
//   2. A force that already gives x the largest weight x could ever receive is
//      taken at once without branching (it can't block anything).
//   3. States already shown to fail are not searched again.
// If the simultaneous rule succeeds, so does the sequential one (it is one
// particular order), which settles most sets without any search.
export class SearchLimitError extends Error {
  constructor(message) {
    super(message)
    this.name = 'SearchLimitError'
  }
}

const SEQUENTIAL_STATE_LIMIT = 200000

// Returns a list of forces that colors every vertex starting from `start`,
// or null when no order of forces does. Used both to decide whether a set is
// a sequential forcing set and to play out a completing order in the UI.
const sequentialSearch = (graph, start, params, poll) => {
  const { n, nbrs } = graph
  const r = params.r
  const failed = new Set()
  let visited = 0

  const upperBound = (state, x) => {
    let bound = 0
    const list = nbrs[x]
    for (let i = 0; i < list.length; i += 1) {
      const u = list[i]
      const potential = state.colored[u] ? state.weights[u] - 1 : r - 2
      if (potential > bound) bound = potential
    }
    return bound
  }

  const settle = (state, path) => {
    let current = state
    for (;;) {
      const { best, from } = boundedActive(graph, current)
      let applied = false
      for (let x = 0; x < n; x += 1) {
        if (from[x] === -1) continue
        if (best[x] >= upperBound(current, x)) {
          path.push([from[x], x])
          current = boundedApplyForce(graph, current, [from[x], x])
          applied = true
          break
        }
      }
      if (!applied) return current
    }
  }

  const search = rawState => {
    poll()
    visited += 1
    if (visited > SEQUENTIAL_STATE_LIMIT) {
      throw new SearchLimitError('The sequential bounded chain rule needs too large a search on this graph.')
    }
    const path = []
    const state = settle(rawState, path)
    if (allColored(state.colored)) return path
    const key = state.weights.join(',')
    if (failed.has(key)) return null
    const { from } = boundedActive(graph, state)
    for (let x = 0; x < n; x += 1) {
      if (from[x] === -1) continue
      const rest = search(boundedApplyForce(graph, state, [from[x], x]))
      if (rest) return [...path, [from[x], x], ...rest]
    }
    failed.add(key)
    return null
  }

  return search(start)
}

/**
 * A completing order of forces for the sequential bounded chain rule from
 * the given state, or null if there is none.
 */
export const findSequentialOrder = (graph, state, params, poll = noop) => sequentialSearch(graph, state, params, poll)

const boundedChainSequential = {
  init: boundedInit,
  allowedForces: boundedAllowed,
  // A "round" of the sequential rule is a single force; the step-through view
  // lets the user choose which one with applyForce.
  applyRound(graph, state) {
    const forces = boundedAllowed(graph, state)
    if (forces.length === 0) return { forces, state }
    return { forces: [forces[0]], state: boundedApplyForce(graph, state, forces[0]) }
  },
  applyForce: boundedApplyForce,
  isForcingSet(graph, initialSet, params, poll = noop) {
    if (!allColored(kForcingClosure(graph, initialSet, 1, poll))) return false
    if (boundedChainSimultaneous.isForcingSet(graph, initialSet, params, poll)) return true
    return sequentialSearch(graph, boundedInit(graph, initialSet, params), params, poll) !== null
  },
}

export const RULES = {
  standard,
  psd,
  skew,
  looped,
  'k-forcing': kForcing,
  'power-domination': powerDomination,
  transmission,
  'fault-tolerant': faultTolerant,
  'bounded-chain-simultaneous': boundedChainSimultaneous,
  'bounded-chain-sequential': boundedChainSequential,
}

export { countColored, forEachSubsetOfSize }
