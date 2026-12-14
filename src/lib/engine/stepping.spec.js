import { describe, expect, it } from 'vitest'
import {
  VARIANTS,
  allowedForces,
  applyChosenForce,
  coloredVerticesOf,
  displayedState,
  makeGraph,
  normalizeParams,
  processKey,
  startProcess,
  stepProcess,
  usesChosenForces,
  vertexWeights,
} from './index'

const fromEdges = (n, edges) => {
  const m = Array.from({ length: n }, () => Array(n).fill(0))
  for (const [a, b] of edges) {
    m[a][b] = 1
    m[b][a] = 1
  }
  return m
}
const petersen = makeGraph(fromEdges(10, [
  [0, 1], [1, 2], [2, 3], [3, 4], [4, 0],
  [0, 5], [1, 6], [2, 7], [3, 8], [4, 9],
  [5, 7], [7, 9], [9, 6], [6, 8], [8, 5],
]))

const paramsFor = id => normalizeParams(id, { loopedVertices: [0, 5] })

// What the step-through view does: start from a coloring, take a few steps
// and keep the last state, tagged with the variant it was made under.
const steppedState = (graph, id, initial) => {
  const params = paramsFor(id)
  let state = startProcess(graph, id, params, initial)
  for (let i = 0; i < 3; i += 1) {
    if (usesChosenForces(id)) {
      const [force] = allowedForces(graph, id, params, state)
      if (force) state = applyChosenForce(graph, id, params, state, force)
    } else {
      state = stepProcess(graph, id, params, state).state
    }
  }
  return { key: processKey(id, params), state }
}

describe('displayedState', () => {
  const ids = VARIANTS.map(v => v.id)

  it('keeps the stored state while the variant and parameters are the same', () => {
    for (const id of ids) {
      const stored = steppedState(petersen, id, [0, 1, 2, 3, 4])
      const shown = displayedState(petersen, id, paramsFor(id), stored, coloredVerticesOf(stored.state))
      expect(shown).toBe(stored.state)
    }
  })

  // Regression: a zero forcing state has no chain weights, so reading the
  // sequential rule's available forces from it threw while rendering and
  // blanked the page when the variant was switched after stepping.
  it('starts a fresh process for a new variant, so every rule gets a state of its own shape', () => {
    const stale = steppedState(petersen, 'standard', [0, 1, 2, 3, 4, 5, 6])
    expect(() => allowedForces(petersen, 'bounded-chain-sequential', paramsFor('bounded-chain-sequential'), stale.state)).toThrow()

    for (const from of ids) {
      for (const to of ids) {
        if (from === to) continue
        const stored = steppedState(petersen, from, [0, 1, 2, 3, 4, 5, 6])
        const colored = coloredVerticesOf(stored.state)
        const params = paramsFor(to)
        const shown = displayedState(petersen, to, params, stored, colored)
        expect(shown).toEqual(startProcess(petersen, to, params, [...colored]))
        expect(() => {
          allowedForces(petersen, to, params, shown)
          stepProcess(petersen, to, params, shown)
          vertexWeights(to, shown)
        }).not.toThrow()
      }
    }
  })

  it('starts a fresh process when a parameter changes', () => {
    const stored = steppedState(petersen, 'bounded-chain-sequential', [0, 1, 2, 3, 4])
    const params = normalizeParams('bounded-chain-sequential', { r: 5 })
    const shown = displayedState(petersen, 'bounded-chain-sequential', params, stored, coloredVerticesOf(stored.state))
    expect(shown).not.toBe(stored.state)
    expect(Math.max(...shown.weights)).toBe(5)
  })

  it('starts a fresh process after a hand edit or for a different graph', () => {
    const stored = steppedState(petersen, 'standard', [0, 1, 2, 3, 4])
    expect(displayedState(petersen, 'standard', paramsFor('standard'), null, new Set([1]))).toEqual(
      startProcess(petersen, 'standard', paramsFor('standard'), [1]),
    )
    const smaller = makeGraph(fromEdges(4, [[0, 1], [1, 2], [2, 3]]))
    const shown = displayedState(smaller, 'standard', paramsFor('standard'), stored, new Set([0, 7]))
    expect(shown.colored.length).toBe(4)
    expect([...coloredVerticesOf(shown)]).toEqual([0])
  })
})
