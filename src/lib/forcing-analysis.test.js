const assert = require('assert')
const fs = require('fs')
const path = require('path')
const babel = require('@babel/core')

const moduleCache = new Map()

const loadModule = modulePath => {
  const resolved = path.resolve(__dirname, modulePath)
  if (moduleCache.has(resolved)) {
    return moduleCache.get(resolved)
  }

  const sourceCode = fs.readFileSync(resolved, 'utf8')
  const transformedCode = babel.transformSync(sourceCode, {
    presets: [['@babel/preset-env', { modules: 'commonjs' }]],
    sourceType: 'module',
    filename: resolved,
  }).code

  const moduleObject = { exports: {} }
  moduleCache.set(resolved, moduleObject.exports)

  const localRequire = request => {
    if (!request.startsWith('.')) {
      return require(request)
    }

    const requestPath = path.extname(request) ? request : `${request}.js`
    return loadModule(path.relative(__dirname, path.resolve(path.dirname(resolved), requestPath)))
  }

  new Function('require', 'module', 'exports', transformedCode)(localRequire, moduleObject, moduleObject.exports)
  moduleCache.set(resolved, moduleObject.exports)
  return moduleObject.exports
}

const analysis = loadModule('./forcing-analysis.js')
const shared = loadModule('./forcing-analysis-shared.js')
const { encodeGraph6 } = loadModule('./graph6.js')

const pathGraph5 = [
  [0, 1, 0, 0, 0],
  [1, 0, 1, 0, 0],
  [0, 1, 0, 1, 0],
  [0, 0, 1, 0, 1],
  [0, 0, 0, 1, 0],
]
const toTypedRows = rows => rows.map(row => Float64Array.from(row))

// --- shared helpers ---
assert.strictEqual(shared.createOperationState().status, shared.COMPUTE_STATUS.IDLE, 'Computations should begin idle until explicitly triggered')
assert.strictEqual(shared.clampIndex(-1, 3), 0, 'Previous navigation should clamp at the first entry')
assert.strictEqual(shared.clampIndex(9, 3), 2, 'Next navigation should clamp at the last entry')
assert.strictEqual(shared.clampIndex(4, 0), 0, 'An empty list clamps to 0')
assert.strictEqual(shared.isResultStale('a', 'b'), true, 'Mismatched graph+variant keys should be stale')
assert.strictEqual(shared.isResultStale('a', 'a'), false, 'Matching graph+variant keys should stay fresh')

const graph6String = encodeGraph6(pathGraph5)
const key = params => shared.createCacheKey({ graph6String, operation: 'variant', variant: 'transmission', params })
assert.notStrictEqual(key({ alpha: 0.5, beta: 0.5 }), key({ alpha: 0.5, beta: 0.4 }), 'Cache keys should include variant parameters')
assert.strictEqual(key({ alpha: 0.5, beta: 0.5 }), key({ beta: 0.5, alpha: 0.5 }), 'Cache keys should not depend on parameter order')
const loopKey = vertices => shared.createCacheKey({ graph6String, operation: 'fort', variant: 'fort', loopedVertices: vertices })
assert.strictEqual(loopKey(new Set([3, 1])), loopKey(new Set([1, 3])), 'Cache keys for loop configurations should be independent of insertion order')
assert.notStrictEqual(loopKey(new Set([1])), loopKey(new Set([1, 3])), 'Cache keys should change when the loop configuration changes')
assert.strictEqual(
  shared.createCacheKey({ graph6String, operation: 'variant', variant: 'looped', params: { loopedVertices: [2, 0] } }),
  shared.createCacheKey({ graph6String, operation: 'variant', variant: 'looped', params: { loopedVertices: [0, 2] } }),
  'Looped-vertex parameters should be sorted in cache keys',
)
assert.strictEqual(shared.normalizeAdvancedVariant('looped'), shared.ADVANCED_VARIANTS.FORT, 'A stored variant that no longer exists falls back to forts')
assert.strictEqual(shared.normalizeAdvancedVariant('blocking-sets'), 'blocking-sets')
assert.strictEqual(shared.largestSubsetCount(4), 6)
assert.strictEqual(shared.largestSubsetCount(25), 5200300)

// --- maximum nullity ---
assert.strictEqual(analysis.computeMaximumNullityResult({ adjacencyData: pathGraph5, graph6String }).value, 1, 'P5 should have maximum nullity 1')
assert.strictEqual(
  analysis.computeMaximumNullityResult({ adjacencyData: toTypedRows(pathGraph5), graph6String }).value,
  1,
  'Typed-array rows must give the same maximum nullity',
)
const bigPath = Array.from({ length: 9 }, (_, i) => Array.from({ length: 9 }, (_, j) => (Math.abs(i - j) === 1 ? 1 : 0)))
const bigPathNullity = analysis.computeMaximumNullityResult({ adjacencyData: bigPath, graph6String: encodeGraph6(bigPath) })
assert.strictEqual(bigPathNullity.value, null, 'Graphs outside the lookup table give no value')
assert.match(bigPathNullity.unavailableReason, /at most 8 vertices; this graph has 9/, 'and say why, without an error')
const twoEdges = [[0, 1, 0, 0], [1, 0, 0, 0], [0, 0, 0, 1], [0, 0, 1, 0]]
assert.strictEqual(analysis.computeMaximumNullityResult({ adjacencyData: twoEdges, graph6String: encodeGraph6(twoEdges) }).value, 2, 'The table covers disconnected graphs too')

// --- variant results ---
const standard = analysis.computeVariantResult({ adjacencyData: pathGraph5, variant: 'standard' })
assert.strictEqual(standard.number, 1, 'P5 should have forcing number 1')
assert.strictEqual(standard.totalSets, 2, 'P5 has two minimum zero forcing sets, its end vertices')
assert.deepStrictEqual(standard.orbits.map(orbit => orbit.representative), [[0]], 'Both end vertices form one orbit')
assert.strictEqual(standard.automorphismGroupOrder, '2')

const faultTolerant = analysis.computeVariantResult({ adjacencyData: pathGraph5, variant: 'fault-tolerant', params: { faults: 1 } })
assert.strictEqual(faultTolerant.number, 2, 'P5 should have fault-tolerant forcing number 2')
assert.deepStrictEqual(faultTolerant.orbits.map(orbit => orbit.representative), [[0, 4]])

const transmission = analysis.computeVariantResult({ adjacencyData: pathGraph5, variant: 'transmission', params: { alpha: 1, beta: 1 } })
assert.strictEqual(transmission.number, 1, 'Transmission with alpha = beta = 1 matches zero forcing on P5')

const clamped = analysis.computeVariantResult({ adjacencyData: pathGraph5, variant: 'k-forcing', params: { k: -3 } })
assert.deepStrictEqual(clamped.params, { k: 1 }, 'Out-of-range parameters are clamped before the search')

const typed = analysis.computeVariantResult({ adjacencyData: toTypedRows(pathGraph5), variant: 'psd' })
const plain = analysis.computeVariantResult({ adjacencyData: pathGraph5, variant: 'psd' })
assert.deepStrictEqual(typed, plain, 'Typed-array rows must give the same result as plain rows')

assert.throws(
  () => analysis.computeVariantResult({ adjacencyData: pathGraph5, variant: 'not-a-variant' }),
  /Unsupported forcing variant/,
)

let polls = 0
assert.throws(
  () => analysis.computeVariantResult({ adjacencyData: pathGraph5, variant: 'standard', checkCancelled: () => (polls += 1) > 2 }),
  error => error instanceof analysis.CancellationError,
  'Cancellation should stop the search',
)

console.log('forcing analysis tests passed')
