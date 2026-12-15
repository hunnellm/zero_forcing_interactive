import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import PropTypes from 'prop-types'
import { useLocalStorage } from '../../hooks'
import { useApp } from '../../context'
import { Matrix } from 'ml-matrix'
import {
  addNodeToMatrix,
  addEdgeToMatrix,
  removeNodeFromMatrix,
  buildEdgeListFromMatrix,
  isValidAdjacencyMatrix,
  remapNodesAfterRemoval,
  remapVerticesAfterRemoval,
  sanitizeAdjacencyMatrix,
} from '../../lib/matrix-utils'
import { encodeGraph6 } from '../../lib/graph6'
import { computeInitialLayout } from '../../lib/layout'
import { formatLoopAnalysisError } from '../computation-panel-shared'
import {
  computeMaximumLoopedForcing,
  isCancelledError,
  registerForcingWorkerFactory,
} from '../../lib/api'
import {
  VARIANTS,
  allowedForces,
  applyChosenForce,
  coloredVerticesOf,
  completingOrder,
  displayedState,
  fortDefinition,
  getVariant,
  isFullyColored,
  makeGraph,
  MAX_FORT_VERTICES,
  normalizeParams,
  processKey,
  stepProcess,
  usesChosenForces,
  vertexWeights,
} from '../../lib/engine/index'
import {
  ADVANCED_VARIANTS,
  COMPUTE_OPERATIONS,
  COMPUTE_STATUS,
  MAX_LOOP_VERTICES,
  clampIndex,
  createCacheKey,
  createOperationState,
  isResultStale,
} from '../../lib/forcing-analysis-shared'
import { useAnalysisWorker } from './use-analysis-worker'

const initialGraph = []

// Maximum looped forcing runs in this worker (see
// src/lib/forcing/compute-core.js and src/workers/forcing.worker.js). The
// registration happens here, once, because src/lib/api.js is also loaded by
// the plain-Node test harness and so must never reference
// `Worker`/`import.meta` itself.
const FORCING_WORKER_SUPPORTED = typeof Worker !== 'undefined'
if (FORCING_WORKER_SUPPORTED) {
  registerForcingWorkerFactory(() => new Worker(new URL('../../workers/forcing.worker.js', import.meta.url)))
}

// Normalised coordinate space used for layout computation; the ForceGraph
// camera adapts independently, so this only needs to be internally
// consistent. Shared between the initial layout pass and manual redraw so
// both produce identical balancing/placement.
const LAYOUT_WIDTH = 500
const LAYOUT_HEIGHT = 400

// Delay between steps while playing a forcing process.
const PLAY_DELAY_MS = 600

const VARIANT_IDS = new Set(VARIANTS.map(variant => variant.id))
const WEIGHTED_VARIANTS = new Set(['transmission', 'bounded-chain-simultaneous', 'bounded-chain-sequential'])

const GraphContext = createContext({})

export const useGraph = () => useContext(GraphContext)

export const GraphProvider = ({ children }) => {
  // matrix will be the 2d array
  const [matrix, setMatrix] = useLocalStorage('adjacency-matrix', initialGraph)

  // Persisted `adjacency-matrix` localStorage data can become malformed
  // (ragged rows, wrong dimensions) if it was written by an older/buggy
  // build or corrupted externally. Repair it once on mount to the nearest
  // valid symmetric square binary matrix (see sanitizeAdjacencyMatrix)
  // rather than resetting to an empty graph, so a user's existing valid
  // graph is preserved.
  useEffect(() => {
    if (!isValidAdjacencyMatrix(matrix)) {
      setMatrix(sanitizeAdjacencyMatrix(matrix))
    }
    // Intentionally runs once, on mount, to repair whatever was loaded from
    // localStorage; every other matrix update already goes through the
    // mutation helpers in matrix-utils.
    // eslint-disable-next-line
  }, [])

  // adjacencyMatrix will be the instance of the Matrix object, which
  // provides all those calculation helpers. Sanitize defensively here too,
  // since `new Matrix(...)` throws synchronously on a ragged array and the
  // effect above only runs after the first render.
  const adjacencyMatrix = useMemo(() => new Matrix(sanitizeAdjacencyMatrix(matrix)), [matrix])
  // ml-matrix stores each row of `adjacencyMatrix.data` as a Float64Array.
  // Workers, the API client and the engine get this plain copy instead.
  const adjacencyRows = useMemo(() => adjacencyMatrix.to2DArray(), [adjacencyMatrix])
  const engineGraph = useMemo(() => makeGraph(adjacencyRows), [adjacencyRows])
  const graph6String = useMemo(() => encodeGraph6(matrix), [matrix])
  const [nodes, setNodes] = useState([])
  const [edges, setEdges] = useState([])
  const [coloredNodes, setColoredNodes] = useState(new Set())
  const [color, setColor] = useLocalStorage('node-color', '#a14f92')
  const [nodeSize, setNodeSize] = useLocalStorage('node-size', 4)
  const [autoRedraw, setAutoRedraw] = useLocalStorage('auto-redraw', false)
  const [drawMode, setDrawMode] = useState(false)
  const [needsFit, setNeedsFit] = useState(false)
  const [showLabels, setShowLabels] = useState(false)
  const { loopConfiguration } = useApp()
  const { loopedVertices } = loopConfiguration

  useEffect(() => {
    setNodes(prev => {
      const prevMap = new Map(prev.map(n => [n.id, n]))
      const rawNodes = [...Array(adjacencyMatrix.rows).keys()].map(i => prevMap.get(i) || { id: i })
      const needsLayout = rawNodes.some(n => !Number.isFinite(n.x))
      if (needsLayout && rawNodes.length > 0) {
        // Use a normalised coordinate space; the ForceGraph camera adapts
        const positions = computeInitialLayout(rawNodes, buildEdgeListFromMatrix(adjacencyMatrix), LAYOUT_WIDTH, LAYOUT_HEIGHT)
        const laid = rawNodes.map(n => {
          const p = positions.get(n.id)
          return p ? { ...n, x: p.x, y: p.y } : n
        })
        setNeedsFit(true)
        return laid
      }
      return rawNodes
    })
    setEdges(buildEdgeListFromMatrix(adjacencyMatrix))
  }, [adjacencyMatrix])

  // Loops are stored by vertex index, so drop any that point past the end of
  // the current graph (e.g. after importing a smaller graph).
  const { setLoopedVertices } = loopConfiguration
  useEffect(() => {
    setLoopedVertices(prev => {
      const inRange = [...prev].filter(vertex => vertex < adjacencyMatrix.rows)
      return inRange.length === prev.size ? prev : new Set(inRange)
    })
  }, [adjacencyMatrix.rows, setLoopedVertices])


  // -------------------------------------------------------------------------
  // Selected variant and its parameters
  // -------------------------------------------------------------------------

  const [storedVariantId, setStoredVariantId] = useLocalStorage('forcing-variant', 'standard')
  // Raw parameter inputs per variant, e.g. { transmission: { alpha: '0.5' } },
  // so switching variants keeps each one's settings.
  const [paramInputs, setParamInputs] = useLocalStorage('forcing-variant-params', {})
  const variantId = VARIANT_IDS.has(storedVariantId) ? storedVariantId : 'standard'
  const variant = getVariant(variantId)
  const variantInputs = useMemo(() => {
    const inputs = paramInputs && typeof paramInputs === 'object' ? paramInputs[variantId] : null
    return inputs && typeof inputs === 'object' ? inputs : {}
  }, [paramInputs, variantId])
  const paramsKey = JSON.stringify(normalizeParams(variantId, { ...variantInputs, loopedVertices: [...loopedVertices] }))
  // Parsed from the key so the object only changes when a value does.
  const params = useMemo(() => JSON.parse(paramsKey), [paramsKey])

  const setParamInput = useCallback((key, value) => {
    setParamInputs(prev => {
      const all = prev && typeof prev === 'object' ? prev : {}
      return { ...all, [variantId]: { ...(all[variantId] || {}), [key]: value } }
    })
  }, [setParamInputs, variantId])

  useEffect(() => {
    if (WEIGHTED_VARIANTS.has(variantId)) setShowLabels(true)
  }, [variantId])

  // -------------------------------------------------------------------------
  // The forcing process on screen
  // -------------------------------------------------------------------------

  // The last engine state the step-through view produced, tagged with the
  // variant and parameters it was made under (see displayedState), or null
  // when the coloring was just edited by hand (the process then starts from
  // that coloring).
  const [storedProcess, setStoredProcess] = useState(null)
  const setProcessState = useCallback(state => {
    setStoredProcess(state ? { key: processKey(variantId, params), state } : null)
  }, [variantId, params])
  const [colorHistory, setColorHistory] = useState([])
  const [lastForces, setLastForces] = useState([])
  const [playing, setPlaying] = useState(false)
  const [playMessage, setPlayMessage] = useState(null)
  const playQueueRef = useRef(null)

  const currentState = useMemo(() => (
    displayedState(engineGraph, variantId, params, storedProcess, coloredNodes)
  ), [storedProcess, engineGraph, variantId, params, coloredNodes])

  const stopPlaying = useCallback(() => {
    setPlaying(false)
    playQueueRef.current = null
  }, [])

  // Hand edits, a new graph or a new variant start a fresh process.
  const restartProcess = useCallback(() => {
    setProcessState(null)
    setLastForces([])
    setPlayMessage(null)
    stopPlaying()
  }, [setProcessState, stopPlaying])

  useEffect(() => {
    setProcessState(null)
    setColorHistory([])
    setLastForces([])
    setPlayMessage(null)
    stopPlaying()
  }, [engineGraph, variantId, paramsKey, setProcessState, stopPlaying])

  const applyNextState = useCallback((nextState, forces) => {
    setColorHistory(prev => [...prev, { coloredNodes, processState: currentState, lastForces }])
    setProcessState(nextState)
    setColoredNodes(coloredVerticesOf(nextState))
    setLastForces(forces)
  }, [coloredNodes, currentState, lastForces, setProcessState])

  // One round of the selected rule. Returns false when the round changes
  // nothing. (Power domination's first round always counts: it moves the
  // process on to the zero forcing rounds even if it colors nothing.)
  const colorStep = useCallback(() => {
    setPlayMessage(null)
    const { forces, state } = stepProcess(engineGraph, variantId, params, currentState)
    if (forces.length === 0 && state.dominated === currentState.dominated) return false
    applyNextState(state, forces)
    return true
  }, [applyNextState, currentState, engineGraph, params, variantId])

  // Forces the user can pick from (sequential bounded chain rule).
  const choosesForces = usesChosenForces(variantId)
  const availableForces = useMemo(() => (
    choosesForces ? allowedForces(engineGraph, variantId, params, currentState) : []
  ), [choosesForces, currentState, engineGraph, params, variantId])

  const chooseForce = useCallback(force => {
    setPlayMessage(null)
    applyNextState(applyChosenForce(engineGraph, variantId, params, currentState, force), [force])
  }, [applyNextState, currentState, engineGraph, params, variantId])

  const stepBack = useCallback(() => {
    if (colorHistory.length === 0) return
    const prev = colorHistory[colorHistory.length - 1]
    setColorHistory(h => h.slice(0, -1))
    setColoredNodes(new Set(prev.coloredNodes))
    setProcessState(prev.processState)
    setLastForces(prev.lastForces)
    setPlayMessage(null)
    stopPlaying()
  }, [colorHistory, setProcessState, stopPlaying])

  const startPlaying = useCallback(() => {
    playQueueRef.current = null
    setPlayMessage(null)
    setPlaying(true)
  }, [])

  // While playing, take one step every PLAY_DELAY_MS until nothing changes.
  // The sequential rule plays an order that colors every vertex, found when
  // Play starts.
  useEffect(() => {
    if (!playing) return undefined
    const timer = window.setTimeout(() => {
      if (choosesForces) {
        if (playQueueRef.current === null) {
          let order = null
          try {
            order = completingOrder(engineGraph, variantId, params, currentState)
          } catch (error) {
            setPlayMessage(error.message)
            stopPlaying()
            return
          }
          if (!order) {
            setPlayMessage(isFullyColored(currentState)
              ? null
              : 'No order of forces colors every vertex from here.')
            stopPlaying()
            return
          }
          playQueueRef.current = order
        }
        const next = playQueueRef.current.shift()
        if (!next) {
          stopPlaying()
          return
        }
        chooseForce(next)
        return
      }
      if (!colorStep()) stopPlaying()
    }, PLAY_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [playing, currentState, choosesForces, chooseForce, colorStep, engineGraph, params, stopPlaying, variantId])

  const weights = useMemo(() => vertexWeights(variantId, currentState), [currentState, variantId])

  const colorNode = useCallback(i => {
    setColoredNodes(prev => new Set([...prev, i]))
    restartProcess()
  }, [restartProcess])

  const uncolorNode = useCallback(i => {
    setColoredNodes(prev => {
      const next = new Set(prev)
      next.delete(i)
      return next
    })
    restartProcess()
  }, [restartProcess])

  const uncolorAllNodes = useCallback(() => {
    setColorHistory([])
    setColoredNodes(new Set())
    restartProcess()
  }, [restartProcess])

  const neighbors = useCallback(i => {
    let neighbors = new Set([i])
    adjacencyRows[i].forEach((entry, j) => {
      if (entry === 1) {
        neighbors.add(j)
      }
    })
    return neighbors
  }, [adjacencyRows])

  const toggleNodeColor = useCallback(i => {
    if (coloredNodes.has(i)) {
      uncolorNode(i)
    } else {
      colorNode(i)
    }
  }, [coloredNodes, colorNode, uncolorNode])

  const toggleNeighborhoodColor = useCallback(id => {
    const hood = neighbors(id)
    setColoredNodes(prev => {
      const next = new Set(prev)
      if (prev.has(id)) {
        hood.forEach(i => next.delete(i))
      } else {
        hood.forEach(i => next.add(i))
      }
      return next
    })
    restartProcess()
  }, [neighbors, restartProcess])

  // Colors exactly `vertices`, e.g. a minimum forcing set from the analysis
  // panel, optionally playing the process from there.
  const loadColoring = useCallback((vertices, { play = false } = {}) => {
    setColorHistory([])
    setColoredNodes(new Set(vertices))
    restartProcess()
    if (play) startPlaying()
  }, [restartProcess, startPlaying])

  // -------------------------------------------------------------------------
  // Analysis: minimum forcing sets for the selected variant
  // -------------------------------------------------------------------------

  const variantWorker = useAnalysisWorker('Unable to compute minimum forcing sets.')
  const variantComputation = variantWorker.state
  const variantCacheKey = useMemo(() => createCacheKey({
    graph6String,
    operation: COMPUTE_OPERATIONS.VARIANT,
    variant: variantId,
    params,
  }), [graph6String, params, variantId])

  const runVariantComputation = useCallback(() => {
    variantWorker.run(COMPUTE_OPERATIONS.VARIANT, {
      adjacencyData: adjacencyRows,
      variant: variantId,
      params,
      reportProgress: true,
    }, variantCacheKey)
  }, [adjacencyRows, params, variantCacheKey, variantId, variantWorker.run])

  const variantResult = variantComputation.result
  const variantResultStale = isResultStale(variantComputation.resultKey, variantCacheKey)
  const orbits = useMemo(() => variantResult?.orbits || [], [variantResult])
  // The stored sets of each orbit, in the order the search found them.
  const orbitMembers = useMemo(() => {
    const members = orbits.map(() => [])
    if (!variantResult) return members
    variantResult.sets.forEach((set, i) => {
      const orbit = variantResult.orbitOfSet[i]
      if (members[orbit]) members[orbit].push(set)
    })
    return members
  }, [orbits, variantResult])

  const [orbitIndex, setOrbitIndex] = useState(0)
  const [memberIndex, setMemberIndex] = useState(0)
  const [showWholeOrbit, setShowWholeOrbit] = useState(false)

  useEffect(() => {
    setOrbitIndex(0)
    setMemberIndex(0)
  }, [variantResult])

  const activeOrbitIndex = clampIndex(orbitIndex, orbits.length)
  const activeMembers = orbitMembers[activeOrbitIndex] || []
  const activeMemberIndex = clampIndex(memberIndex, activeMembers.length)
  const activeSet = useMemo(() => {
    if (variantResultStale || orbits.length === 0) return []
    return showWholeOrbit
      ? (activeMembers[activeMemberIndex] || [])
      : orbits[activeOrbitIndex].representative
  }, [activeMemberIndex, activeMembers, activeOrbitIndex, orbits, showWholeOrbit, variantResultStale])

  const stepOrbit = useCallback(delta => {
    setOrbitIndex(prev => clampIndex(prev + delta, orbits.length))
    setMemberIndex(0)
  }, [orbits.length])

  const stepMember = useCallback(delta => {
    setMemberIndex(prev => clampIndex(prev + delta, activeMembers.length))
  }, [activeMembers.length])

  // -------------------------------------------------------------------------
  // Analysis: maximum nullity
  // -------------------------------------------------------------------------

  const nullityWorker = useAnalysisWorker('Unable to compute the maximum nullity.')
  const nullityCacheKey = useMemo(() => createCacheKey({
    graph6String,
    operation: COMPUTE_OPERATIONS.MAXIMUM_NULLITY,
  }), [graph6String])

  const runNullityComputation = useCallback(() => {
    nullityWorker.run(COMPUTE_OPERATIONS.MAXIMUM_NULLITY, { adjacencyData: adjacencyRows, graph6String }, nullityCacheKey)
  }, [adjacencyRows, graph6String, nullityCacheKey, nullityWorker.run])

  // -------------------------------------------------------------------------
  // Analysis: forts for the selected variant
  // -------------------------------------------------------------------------

  const fortsWorker = useAnalysisWorker('Unable to compute the forts.')
  const fortsComputation = fortsWorker.state
  const variantFortDefinition = useMemo(() => fortDefinition(variantId), [variantId])
  const fortsCacheKey = useMemo(() => createCacheKey({
    graph6String,
    operation: COMPUTE_OPERATIONS.FORTS,
    variant: variantId,
    params,
  }), [graph6String, params, variantId])

  const runFortsComputation = useCallback(() => {
    if (!variantFortDefinition || adjacencyRows.length > MAX_FORT_VERTICES) return
    fortsWorker.run(COMPUTE_OPERATIONS.FORTS, {
      adjacencyData: adjacencyRows,
      variant: variantId,
      params,
    }, fortsCacheKey)
  }, [adjacencyRows, fortsCacheKey, fortsWorker.run, params, variantFortDefinition, variantId])

  const fortsResult = fortsComputation.result
  const fortsResultStale = isResultStale(fortsComputation.resultKey, fortsCacheKey)
  const forts = useMemo(() => (fortsResult?.defined ? fortsResult.forts : []), [fortsResult])
  const [fortIndex, setFortIndex] = useState(0)
  const [showDisjointForts, setShowDisjointForts] = useState(false)

  useEffect(() => {
    setFortIndex(0)
  }, [fortsResult])

  const activeFortIndex = clampIndex(fortIndex, forts.length)
  const fortHighlight = useMemo(() => {
    if (fortsResultStale || !fortsResult?.defined) return []
    if (showDisjointForts) return fortsResult.disjointForts.flat()
    return forts[activeFortIndex] || []
  }, [activeFortIndex, forts, fortsResult, fortsResultStale, showDisjointForts])

  const stepFort = useCallback(delta => {
    setFortIndex(prev => clampIndex(prev + delta, forts.length))
    setShowDisjointForts(false)
  }, [forts.length])

  // The graph rings either the minimum set or the fort, whichever card the
  // user worked with last.
  const [highlightSource, setHighlightSource] = useState('sets')
  useEffect(() => setHighlightSource('sets'), [variantResult, orbitIndex, memberIndex, showWholeOrbit])
  useEffect(() => setHighlightSource('forts'), [fortsResult, fortIndex, showDisjointForts])
  const highlightedSet = highlightSource === 'forts' ? fortHighlight : activeSet

  // -------------------------------------------------------------------------
  // Analysis: maximum looped forcing over every loop configuration
  // -------------------------------------------------------------------------

  const [loopComputation, setLoopComputation] = useState(() => createOperationState())
  const loopCacheRef = useRef(new Map())
  const loopRequestRef = useRef(null)
  const loopTimerRef = useRef(null)

  const loopCacheKey = useMemo(() => createCacheKey({
    graph6String,
    operation: ADVANCED_VARIANTS.MAXIMUM_LOOPED,
  }), [graph6String])

  const stopLoopRequest = useCallback(() => {
    if (loopRequestRef.current) {
      loopRequestRef.current.abort()
      loopRequestRef.current = null
    }
    if (loopTimerRef.current) {
      window.clearInterval(loopTimerRef.current)
      loopTimerRef.current = null
    }
  }, [])

  const cancelLoopComputation = useCallback(() => {
    stopLoopRequest()
    setLoopComputation(prev => ({ ...prev, status: COMPUTE_STATUS.CANCELLED }))
  }, [stopLoopRequest])

  const runLoopComputation = useCallback(() => {
    stopLoopRequest()

    if (adjacencyMatrix.rows > MAX_LOOP_VERTICES) {
      setLoopComputation(prev => ({
        ...prev,
        status: COMPUTE_STATUS.ERROR,
        error: `This computation supports at most ${ MAX_LOOP_VERTICES } vertices; the current graph has ${ adjacencyMatrix.rows }.`,
        elapsedMs: 0,
      }))
      return
    }

    const cachedResult = loopCacheRef.current.get(loopCacheKey)
    if (cachedResult) {
      setLoopComputation({ ...createOperationState(), status: COMPUTE_STATUS.SUCCESS, result: cachedResult, resultKey: loopCacheKey })
      return
    }

    const controller = new AbortController()
    loopRequestRef.current = controller
    const startedAt = Date.now()
    const requestKey = loopCacheKey

    setLoopComputation(prev => ({ ...prev, status: COMPUTE_STATUS.RUNNING, error: null, elapsedMs: 0 }))

    loopTimerRef.current = window.setInterval(() => {
      setLoopComputation(prev => (
        prev.status === COMPUTE_STATUS.RUNNING ? { ...prev, elapsedMs: Date.now() - startedAt } : prev
      ))
    }, 100)

    computeMaximumLoopedForcing({
      adjacencyMatrix: adjacencyRows,
      signal: controller.signal,
    }).then(response => {
      if (loopRequestRef.current !== controller) return
      stopLoopRequest()
      loopCacheRef.current.set(requestKey, response.result)
      setLoopComputation({
        ...createOperationState(),
        status: COMPUTE_STATUS.SUCCESS,
        result: response.result,
        resultKey: requestKey,
        elapsedMs: Date.now() - startedAt,
      })
    }).catch(error => {
      // If cancelled, cancelLoopComputation already set CANCELLED status.
      if (isCancelledError(error) || loopRequestRef.current !== controller) return
      stopLoopRequest()
      setLoopComputation(prev => ({
        ...prev,
        status: COMPUTE_STATUS.ERROR,
        error: formatLoopAnalysisError(error),
        elapsedMs: Date.now() - startedAt,
      }))
    })
  }, [adjacencyMatrix.rows, adjacencyRows, loopCacheKey, stopLoopRequest])

  useEffect(() => stopLoopRequest, [stopLoopRequest])

  // -------------------------------------------------------------------------
  // Editing the graph
  // -------------------------------------------------------------------------

  const toggleDrawMode = useCallback(() => setDrawMode(d => !d), [])

  const toggleAutoRedraw = useCallback(() => setAutoRedraw(v => !v), [])

  const toggleShowLabels = useCallback(() => setShowLabels(v => !v), [])

  // Explicit "redraw" action. This intentionally reuses the exact same
  // layout algorithm/parameters (computeInitialLayout) used to place the
  // graph on first display, so a redraw always reproduces the same
  // deterministic balancing regardless of the Auto Redraw toggle.
  const triggerManualRedraw = useCallback(() => {
    setNodes(prev => {
      if (!prev.length) return prev
      const positions = computeInitialLayout(prev, buildEdgeListFromMatrix(adjacencyMatrix), LAYOUT_WIDTH, LAYOUT_HEIGHT)
      return prev.map(n => {
        const p = positions.get(n.id)
        return p ? { ...n, x: p.x, y: p.y, fx: undefined, fy: undefined } : n
      })
    })
    setNeedsFit(true)
  }, [adjacencyMatrix])

  const clearNeedsFit = useCallback(() => setNeedsFit(false), [])

  // Refit the camera, e.g. after the phone bottom sheet changes height.
  const requestFit = useCallback(() => setNeedsFit(true), [])

  const resetGraph = useCallback(() => {
    setMatrix(initialGraph)
    setLoopedVertices(new Set())
    setNodes([])
    setEdges([])
    setColorHistory([])
    setColoredNodes(new Set())
    setDrawMode(false)
  }, [setMatrix, setLoopedVertices])

  const addNode = useCallback((position = null) => {
    const nextId = matrix.length
    setMatrix(addNodeToMatrix(matrix))
    setColorHistory([])
    setColoredNodes(new Set())

    const hasPosition = position && Number.isFinite(position.x) && Number.isFinite(position.y)
    const x = hasPosition ? position.x : (Math.random() - 0.5) * 100
    const y = hasPosition ? position.y : (Math.random() - 0.5) * 100
    setNodes(prev => [
      ...prev,
      {
        id: nextId,
        x,
        y,
        fx: hasPosition ? x : undefined,
        fy: hasPosition ? y : undefined,
      },
    ])
  }, [matrix])

  const removeNode = useCallback(nodeId => {
    setMatrix(removeNodeFromMatrix(matrix, nodeId))
    setNodes(prev => remapNodesAfterRemoval(prev, nodeId))
    setLoopedVertices(prev => remapVerticesAfterRemoval(prev, nodeId))
    setColorHistory([])
    setColoredNodes(new Set())
  }, [matrix, setLoopedVertices])

  const addEdge = useCallback((srcId, tgtId) => {
    setMatrix(addEdgeToMatrix(matrix, srcId, tgtId))
  }, [matrix])

  return (
    <GraphContext.Provider value={{
      graph: {
        nodes,
        edges,
        adjacencyMatrix,
        graph6String,
        setMatrix,
        colorNode,
        coloredNodes,
        toggleNodeColor,
        toggleNeighborhoodColor,
        uncolorAllNodes,
        neighbors,
        addNode,
        addEdge,
        removeNode,
        drawMode,
        toggleDrawMode,
        triggerManualRedraw,
        needsFit,
        clearNeedsFit,
        requestFit,
        resetGraph,
        loadColoring,
        forcing: {
          variants: VARIANTS,
          variant,
          variantId,
          setVariantId: setStoredVariantId,
          params,
          paramInputs: variantInputs,
          setParamInput,
          weights,
          lastForces,
          choosesForces,
          availableForces,
          chooseForce,
          playing,
          play: startPlaying,
          pause: stopPlaying,
          playMessage,
          complete: isFullyColored(currentState),
          loopedVertices,
          toggleLoopedVertex: loopConfiguration.toggleLoopedVertex,
        },
        settings: {
          color,
          setColor,
          nodeSize,
          setNodeSize,
          autoRedraw,
          toggleAutoRedraw,
          showLabels,
          toggleShowLabels,
        },
        analysis: {
          sets: {
            status: variantComputation.status,
            elapsedMs: variantComputation.elapsedMs,
            progress: variantComputation.progress,
            result: variantResult,
            error: variantComputation.error,
            stale: variantResultStale,
            compute: runVariantComputation,
            cancel: variantWorker.cancel,
            orbitIndex: activeOrbitIndex,
            orbitMembers: activeMembers,
            memberIndex: activeMemberIndex,
            showWholeOrbit,
            setShowWholeOrbit,
            previousOrbit: () => stepOrbit(-1),
            nextOrbit: () => stepOrbit(1),
            previousMember: () => stepMember(-1),
            nextMember: () => stepMember(1),
            activeSet,
          },
          nullity: {
            status: nullityWorker.state.status,
            elapsedMs: nullityWorker.state.elapsedMs,
            result: nullityWorker.state.result,
            error: nullityWorker.state.error,
            stale: isResultStale(nullityWorker.state.resultKey, nullityCacheKey),
            compute: runNullityComputation,
            cancel: nullityWorker.cancel,
          },
          forts: {
            definition: variantFortDefinition,
            maxVertices: MAX_FORT_VERTICES,
            status: fortsComputation.status,
            elapsedMs: fortsComputation.elapsedMs,
            result: fortsResult,
            error: fortsComputation.error,
            stale: fortsResultStale,
            compute: runFortsComputation,
            cancel: fortsWorker.cancel,
            fortIndex: activeFortIndex,
            previousFort: () => stepFort(-1),
            nextFort: () => stepFort(1),
            activeFort: fortsResultStale ? [] : (forts[activeFortIndex] || []),
            showDisjointForts,
            setShowDisjointForts,
            loopedVertices,
            toggleLoopedVertex: loopConfiguration.toggleLoopedVertex,
          },
          maximumLooped: {
            status: loopComputation.status,
            elapsedMs: loopComputation.elapsedMs,
            result: loopComputation.result,
            error: loopComputation.error,
            stale: isResultStale(loopComputation.resultKey, loopCacheKey),
            compute: runLoopComputation,
            cancel: cancelLoopComputation,
            workerSupported: FORCING_WORKER_SUPPORTED,
          },
          highlightedSet,
        },
      },
      colorStep,
      stepBack,
      canStepBack: colorHistory.length > 0,
      matrix,
      setMatrix,
    }}>
      { children }
    </GraphContext.Provider>
  )
}

GraphProvider.propTypes = { children: PropTypes.node }
