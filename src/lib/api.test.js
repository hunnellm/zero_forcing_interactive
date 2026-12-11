const assert = require('assert')
const fs = require('fs')
const path = require('path')
const babel = require('@babel/core')

const sourcePath = path.resolve(__dirname, './api.js')
const sourceCode = fs.readFileSync(sourcePath, 'utf8')
const transformedCode = babel.transformSync(sourceCode, {
  presets: [['@babel/preset-env', { modules: 'commonjs', targets: { node: 'current' } }]],
  sourceType: 'module',
}).code

const moduleObject = { exports: {} }
new Function('module', 'exports', transformedCode)(moduleObject, moduleObject.exports)
const {
  computeLoopedForcing,
  computeMaximumLoopedForcing,
  computeLoopForts,
  computeLoopBlockingSets,
  registerForcingWorkerFactory,
  ForcingApiError,
  isCancelledError,
} = moduleObject.exports

const PATH_GRAPH = [
  [0, 1, 0],
  [1, 0, 1],
  [0, 1, 0],
]

// Minimal stand-in for the real forcing Web Worker (see
// src/workers/forcing.worker.js): a fake message-based transport so
// worker-first behavior can be exercised without a real Worker/DOM.
class FakeWorker {
  constructor(respond) {
    this.respond = respond
    this.listeners = {}
    this.terminated = false
  }

  addEventListener(type, handler) {
    this.listeners[type] = this.listeners[type] || []
    this.listeners[type].push(handler)
  }

  removeEventListener(type, handler) {
    this.listeners[type] = (this.listeners[type] || []).filter(fn => fn !== handler)
  }

  emit(type, event) {
    for (const handler of (this.listeners[type] || [])) handler(event)
  }

  postMessage(message) {
    this.respond(message, this)
  }

  terminate() {
    this.terminated = true
  }
}

// Replies to each request with `result(message)`, or with an error payload.
const replyingWorker = reply => () => new FakeWorker((message, worker) => {
  if (message.type === 'cancel') return
  setTimeout(() => worker.emit('message', { data: { id: message.id, ...reply(message) } }), 0)
})

async function main() {
  // --- every operation goes to the worker, with sorted loops and no time limit ---
  const seen = []
  registerForcingWorkerFactory(replyingWorker(message => {
    seen.push(message)
    return { ok: true, result: { op: message.op, number: 1, sets: [[0]] } }
  }))
  let response = await computeLoopedForcing({ adjacencyMatrix: PATH_GRAPH, loopedVertices: new Set([2, 0]) })
  assert.strictEqual(response.result.op, 'looped')
  assert.strictEqual(response.meta.vertexCount, 3)
  assert.deepStrictEqual(seen[0].payload.loopedVertices, [0, 2])
  assert.deepStrictEqual(seen[0].payload.adjacencyMatrix, PATH_GRAPH)
  assert.strictEqual(seen[0].timeoutMs, null)
  response = await computeMaximumLoopedForcing({ adjacencyMatrix: PATH_GRAPH })
  assert.strictEqual(response.result.op, 'maximum-looped')
  response = await computeLoopForts({ adjacencyMatrix: PATH_GRAPH, loopedVertices: [] })
  assert.strictEqual(response.result.op, 'forts')
  response = await computeLoopBlockingSets({ adjacencyMatrix: PATH_GRAPH, loopedVertices: [] })
  assert.strictEqual(response.result.op, 'blocking-sets')

  // --- typed-array rows (ml-matrix Matrix#data) are sent as plain arrays ---
  seen.length = 0
  await computeLoopedForcing({ adjacencyMatrix: PATH_GRAPH.map(row => Float64Array.from(row)), loopedVertices: [] })
  assert.ok(seen[0].payload.adjacencyMatrix.every(Array.isArray))
  assert.deepStrictEqual(seen[0].payload.adjacencyMatrix, PATH_GRAPH)

  // --- a computation error reported by the worker is surfaced ---
  registerForcingWorkerFactory(replyingWorker(() => ({ ok: false, error: { code: 'error', message: 'computation blew up' } })))
  await assert.rejects(
    () => computeLoopedForcing({ adjacencyMatrix: PATH_GRAPH, loopedVertices: [] }),
    error => error instanceof ForcingApiError && error.message === 'computation blew up' && error.cause?.code === 'error',
  )

  // --- a worker-reported cancellation is an AbortError ---
  registerForcingWorkerFactory(replyingWorker(() => ({ ok: false, error: { code: 'cancelled', message: 'stop' } })))
  await assert.rejects(
    () => computeLoopedForcing({ adjacencyMatrix: PATH_GRAPH, loopedVertices: [] }),
    error => isCancelledError(error),
  )

  // --- no worker available: a clear error, never a network request ---
  global.fetch = () => { throw new Error('fetch should not have been called') }
  registerForcingWorkerFactory(() => { throw new Error('Worker is not supported in this environment.') })
  await assert.rejects(
    () => computeLoopedForcing({ adjacencyMatrix: PATH_GRAPH, loopedVertices: [] }),
    error => error instanceof ForcingApiError && /Web Workers/.test(error.message),
  )
  registerForcingWorkerFactory(null)
  await assert.rejects(
    () => computeLoopedForcing({ adjacencyMatrix: PATH_GRAPH, loopedVertices: [] }),
    error => error instanceof ForcingApiError,
  )

  // --- a crashed worker is replaced on the next request ---
  let created = 0
  registerForcingWorkerFactory(() => {
    created += 1
    const crash = created === 1
    return new FakeWorker((message, worker) => {
      if (message.type === 'cancel') return
      setTimeout(() => (crash
        ? worker.emit('error', new Error('boom'))
        : worker.emit('message', { data: { id: message.id, ok: true, result: { number: 4 } } })), 0)
    })
  })
  await assert.rejects(
    () => computeLoopedForcing({ adjacencyMatrix: PATH_GRAPH, loopedVertices: [] }),
    error => error instanceof ForcingApiError && /stopped unexpectedly/.test(error.message),
  )
  response = await computeLoopedForcing({ adjacencyMatrix: PATH_GRAPH, loopedVertices: [] })
  assert.strictEqual(response.result.number, 4)
  assert.strictEqual(created, 2)

  // --- cancelling while the worker is in flight rejects with an AbortError
  // and tells the worker to stop ---
  let cancelMessage = null
  registerForcingWorkerFactory(() => new FakeWorker(message => {
    if (message.type === 'cancel') cancelMessage = message
  }))
  const controller = new AbortController()
  const pending = computeLoopedForcing({ adjacencyMatrix: PATH_GRAPH, loopedVertices: [], signal: controller.signal })
  controller.abort()
  await assert.rejects(() => pending, error => isCancelledError(error))
  assert.ok(cancelMessage, 'aborting should notify the worker so it can stop cooperatively')

  // --- invalid adjacency matrix: rejects before reaching the worker ---
  await assert.rejects(
    () => computeLoopedForcing({ adjacencyMatrix: null, loopedVertices: [] }),
    error => error instanceof ForcingApiError && /must be an array/.test(error.message),
  )
  await assert.rejects(
    () => computeLoopedForcing({ adjacencyMatrix: [[0, 1], [1, 0, 0]], loopedVertices: [] }),
    error => error instanceof ForcingApiError && /square/.test(error.message),
  )

  registerForcingWorkerFactory(null)

  console.log('api.test.js: all tests passed')
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
