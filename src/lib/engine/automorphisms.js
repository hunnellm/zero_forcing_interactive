/* global BigInt */
/**
 * automorphisms.js - generators and order of the automorphism group of a
 * (vertex-colored) graph, and orbits of vertex sets under it.
 *
 * The group is found with a stabilizer chain: for each base vertex b_i (from
 * the last to the first) it looks for automorphisms that fix b_0..b_{i-1} and
 * send b_i to each vertex not already in b_i's orbit. Each search is a
 * backtracking search restricted by color refinement. The order of the group
 * is the product of the orbit sizes along the chain.
 *
 * Vertex colors keep apart vertices that must not be swapped, such as looped
 * and unlooped vertices in looped forcing.
 */

import { isAdjacent } from './graph'

const noop = () => {}

// Color refinement (1-dimensional Weisfeiler-Leman): returns a cell index per
// vertex. Two vertices in different cells are never swapped by an automorphism.
export const refineColors = (graph, initialColors) => {
  const { n, nbrs } = graph
  let cells = Int32Array.from({ length: n }, (_, v) => (initialColors ? initialColors[v] : 0))
  let cellCount = -1
  for (;;) {
    const signatures = new Array(n)
    for (let v = 0; v < n; v += 1) {
      const around = Array.from(nbrs[v], w => cells[w]).sort((a, b) => a - b)
      signatures[v] = `${ cells[v] }|${ around.join(',') }`
    }
    const ids = new Map([...new Set(signatures)].sort().map((signature, index) => [signature, index]))
    const next = Int32Array.from(signatures, signature => ids.get(signature))
    if (ids.size === cellCount) return next
    cellCount = ids.size
    cells = next
  }
}

class BudgetExceeded extends Error {}

const DEFAULT_SEARCH_BUDGET = 200000

// Looks for an automorphism that fixes base[0..level-1] and maps
// base[level] to `target`. Returns an Int32Array permutation or null.
const findAutomorphism = (graph, cells, base, level, target, poll, budget) => {
  const { n, nbrs } = graph
  const map = new Int32Array(n).fill(-1)
  const used = new Uint8Array(n)
  const assign = (v, w) => {
    map[v] = w
    used[w] = 1
  }
  for (let i = 0; i < level; i += 1) assign(base[i], base[i])

  // Is v -> w consistent with what has been mapped so far?
  const consistent = (v, w) => {
    if (cells[v] !== cells[w] || used[w]) return false
    let mappedNeighbors = 0
    const list = nbrs[v]
    for (let i = 0; i < list.length; i += 1) {
      const a = list[i]
      if (map[a] === -1) continue
      if (!isAdjacent(graph, w, map[a])) return false
      mappedNeighbors += 1
    }
    let usedNeighbors = 0
    const targetList = nbrs[w]
    for (let i = 0; i < targetList.length; i += 1) if (used[targetList[i]]) usedNeighbors += 1
    return usedNeighbors === mappedNeighbors
  }

  const first = base[level]
  if (!consistent(first, target)) return null
  assign(first, target)

  // Map the rest in an order where each vertex has as many already-mapped
  // neighbors as possible, which prunes the search early.
  const order = []
  const placed = Uint8Array.from(map, w => (w === -1 ? 0 : 1))
  const mappedAround = new Int32Array(n)
  for (let v = 0; v < n; v += 1) if (placed[v]) for (const w of nbrs[v]) mappedAround[w] += 1
  for (let step = order.length; step < n; step += 1) {
    let pick = -1
    for (let v = 0; v < n; v += 1) {
      if (placed[v]) continue
      if (pick === -1 || mappedAround[v] > mappedAround[pick]) pick = v
    }
    if (pick === -1) break
    placed[pick] = 1
    order.push(pick)
    for (const w of nbrs[pick]) mappedAround[w] += 1
  }

  let nodes = 0
  const search = depth => {
    if (depth === order.length) return true
    nodes += 1
    if (nodes > budget) throw new BudgetExceeded()
    if ((nodes & 1023) === 0) poll()
    const v = order[depth]
    for (let w = 0; w < n; w += 1) {
      if (!consistent(v, w)) continue
      assign(v, w)
      if (search(depth + 1)) return true
      map[v] = -1
      used[w] = 0
    }
    return false
  }

  return search(0) ? map : null
}

const orbitOf = (start, generators, n) => {
  const seen = new Uint8Array(n)
  const orbit = [start]
  seen[start] = 1
  for (let i = 0; i < orbit.length; i += 1) {
    for (const g of generators) {
      const w = g[orbit[i]]
      if (!seen[w]) {
        seen[w] = 1
        orbit.push(w)
      }
    }
  }
  return { orbit, seen }
}

/**
 * @returns {{ generators: Int32Array[], order: bigint, complete: boolean }}
 *   `complete` is false when a search ran out of budget; the generators then
 *   generate a subgroup and `order` is that subgroup's order.
 */
export const automorphismGroup = (graph, { vertexColors, poll = noop, budget = DEFAULT_SEARCH_BUDGET } = {}) => {
  const { n } = graph
  const cells = refineColors(graph, vertexColors)
  const base = Array.from({ length: n }, (_, v) => v)
  const generators = []
  let order = 1n
  let complete = true

  for (let level = n - 1; level >= 0; level -= 1) {
    const b = base[level]
    let { orbit, seen } = orbitOf(b, generators, n)
    for (let target = 0; target < n; target += 1) {
      if (seen[target] || cells[target] !== cells[b]) continue
      // A vertex fixed earlier in the chain can't be an image of b.
      if (base.indexOf(target) < level) continue
      poll()
      let g = null
      try {
        g = findAutomorphism(graph, cells, base, level, target, poll, budget)
      } catch (error) {
        if (!(error instanceof BudgetExceeded)) throw error
        complete = false
      }
      if (g) {
        generators.push(g)
        ;({ orbit, seen } = orbitOf(b, generators, n))
      }
    }
    order *= BigInt(orbit.length)
  }

  return { generators, order, complete }
}

const setKey = sortedSet => sortedSet.join(',')

const imageOf = (set, permutation) => Array.from(set, v => permutation[v]).sort((a, b) => a - b)

/**
 * Groups vertex sets into orbits under the group generated by `generators`.
 * `sets` must be sorted arrays. Sets whose images fall outside `sets` are
 * still grouped correctly as long as `sets` is closed under the group (true
 * for the full list of minimum forcing sets of an invariant rule).
 *
 * @returns {Int32Array} orbit index for each set, numbered in order of first
 *   appearance in `sets`.
 */
export const orbitIndices = (sets, generators, poll = noop) => {
  const index = new Map(sets.map((set, i) => [setKey(set), i]))
  const parent = Int32Array.from(sets, (_, i) => i)
  const find = i => {
    let root = i
    while (parent[root] !== root) root = parent[root]
    while (parent[i] !== root) {
      const next = parent[i]
      parent[i] = root
      i = next
    }
    return root
  }
  sets.forEach((set, i) => {
    if ((i & 255) === 0) poll()
    for (const g of generators) {
      const j = index.get(setKey(imageOf(set, g)))
      if (j === undefined) continue
      const a = find(i)
      const b = find(j)
      if (a !== b) parent[Math.max(a, b)] = Math.min(a, b)
    }
  })
  const numbering = new Map()
  return Int32Array.from(sets, (_, i) => {
    const root = find(i)
    if (!numbering.has(root)) numbering.set(root, numbering.size)
    return numbering.get(root)
  })
}

// Every set in the orbit of `set` (sorted, in sorted order).
export const orbitOfSet = (set, generators) => {
  const start = [...set].sort((a, b) => a - b)
  const seen = new Map([[setKey(start), start]])
  const queue = [start]
  for (let i = 0; i < queue.length; i += 1) {
    for (const g of generators) {
      const image = imageOf(queue[i], g)
      const key = setKey(image)
      if (!seen.has(key)) {
        seen.set(key, image)
        queue.push(image)
      }
    }
  }
  return [...seen.values()].sort(compareSets)
}

export const compareSets = (a, b) => {
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    if (a[i] !== b[i]) return a[i] - b[i]
  }
  return a.length - b.length
}
