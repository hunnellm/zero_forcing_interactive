import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import PropTypes from 'prop-types'
import { useTheme } from '@mui/material'
import ForceGraph2D from './force-graph'
import { useGraph } from './context'
import { formatWeight } from '../../lib/engine/index'
import { isContinuousRedrawEnabled } from '../../lib/graph-redraw'
import { fitPadding, fitView, nodeMargin } from '../../lib/fit-view'
import { useApp } from '../../context'

export const Graph = ({ nodes, edges, height, width, getBottomInset }) => {
  const theme = useTheme()
  const { graph } = useGraph()
  const { compact } = useApp()
  const fgRef = useRef()
  const [highlightedNodes, setHighlightedNodes] = useState(new Set())
  // In draw mode: the first selected node for edge creation (or null)
  const [drawSrcNode, setDrawSrcNode] = useState(null)
  // Track last click for double-click detection in draw mode
  const lastClickRef = useRef({ nodeId: null, time: 0 })

  // Clear draw selection when leaving draw mode
  useEffect(() => {
    if (!graph.drawMode) {
      setDrawSrcNode(null)
    }
  }, [graph.drawMode])

  const updateHighlight = () => {
    setHighlightedNodes(highlightedNodes)
  }

  // Fit every vertex into the part of the canvas above the control bar.
  // On a phone the padding is larger, so the drawing sits a little zoomed out.
  const fitToScreen = useCallback((duration = 0) => {
    if (!fgRef.current) {
      return
    }
    const bottomInset = getBottomInset ? getBottomInset() : 0
    const view = fitView({
      points: nodes,
      margin: nodeMargin(graph.settings.nodeSize, graph.settings.showLabels),
      width,
      height,
      bottomInset,
      padding: fitPadding(width, height - bottomInset, compact),
    })
    if (view) {
      fgRef.current.centerAt(view.x, view.y, duration)
      fgRef.current.zoom(view.k, duration)
    }
  }, [nodes, width, height, getBottomInset, compact, graph.settings.nodeSize, graph.settings.showLabels])

  // Fit all nodes into view after (re)layout is computed. This effect is the
  // single, shared code path for both the initial layout pass and manual
  // redraw (graph.triggerManualRedraw), so both fit the camera identically.
  useEffect(() => {
    if (graph.needsFit && fgRef.current) {
      // Defer one frame so ForceGraph has processed the new node positions
      requestAnimationFrame(() => {
        fitToScreen(0)
        graph.clearNeedsFit()
      })
    }
  }, [graph.needsFit, graph.clearNeedsFit, fitToScreen])

  // On a phone, refit when the canvas changes size (turning the phone, or the
  // browser bar settling after the first fit), so the drawing never ends up
  // under the control bar. Desktop keeps its camera on resize.
  const lastSizeRef = useRef(null)
  useEffect(() => {
    const previous = lastSizeRef.current
    lastSizeRef.current = { width, height }
    if (!compact || !previous || (previous.width === width && previous.height === height)) {
      return undefined
    }
    const frame = requestAnimationFrame(() => fitToScreen(0))
    return () => cancelAnimationFrame(frame)
  }, [compact, width, height, fitToScreen])

  // Whether the physics simulation is allowed to run continuously. This is
  // the single source of truth for "Auto Redraw" -- nothing else in this
  // component may re-enable continuous ticking when it evaluates to false.
  const continuousRedrawEnabled = isContinuousRedrawEnabled({
    drawMode: graph.drawMode,
    autoRedraw: graph.settings.autoRedraw,
  })

  const requestReheat = useCallback(() => {
    if (fgRef.current) {
      fgRef.current.d3ReheatSimulation()
      return
    }
    requestAnimationFrame(() => {
      if (fgRef.current) {
        fgRef.current.d3ReheatSimulation()
      }
    })
  }, [])

  const extractBackgroundClickCoords = useCallback((event) => {
    const rawEvent = event?.srcEvent || event
    if (!rawEvent) {
      return null
    }

    if (Number.isFinite(rawEvent.offsetX) && Number.isFinite(rawEvent.offsetY)) {
      return { x: rawEvent.offsetX, y: rawEvent.offsetY }
    }

    const touch = rawEvent.touches?.[0] || rawEvent.changedTouches?.[0]
    const clientX = Number.isFinite(rawEvent.clientX) ? rawEvent.clientX : touch?.clientX
    const clientY = Number.isFinite(rawEvent.clientY) ? rawEvent.clientY : touch?.clientY
    const target = rawEvent.currentTarget || rawEvent.target

    if (Number.isFinite(clientX) && Number.isFinite(clientY) && target?.getBoundingClientRect) {
      const rect = target.getBoundingClientRect()
      return {
        x: clientX - rect.left,
        y: clientY - rect.top,
      }
    }

    return null
  }, [])

  const handleHoverNode = node => {
    highlightedNodes.clear()
    if (node) {
      highlightedNodes.add(node.id)
      graph.neighbors(node.id)
        .forEach(i => highlightedNodes.add(i))
    }
    updateHighlight()
  }

  const paintRing = useCallback((node, ctx, color) => {
    ctx.beginPath()
    ctx.arc(node.x, node.y, graph.settings.nodeSize + 1.5, 0, 2 * Math.PI, false)
    ctx.strokeStyle = color || `${ graph.settings.color }66`
    ctx.lineWidth = 3
    ctx.stroke()
  }, [graph.settings])

  const handleClickNode = useCallback((node, event) => {
    if (graph.drawMode) {
      const now = Date.now()
      const isDoubleClick =
        lastClickRef.current.nodeId === node.id &&
        now - lastClickRef.current.time < 300
      lastClickRef.current = { nodeId: node.id, time: now }

      if (isDoubleClick) {
        lastClickRef.current = { nodeId: null, time: 0 }
        setDrawSrcNode(null)
        graph.removeNode(node.id)
        return
      }

      if (drawSrcNode === null) {
        // Select this node as edge source
        setDrawSrcNode(node.id)
      } else if (drawSrcNode === node.id) {
        // Click same node — deselect
        setDrawSrcNode(null)
      } else {
        // Create edge between drawSrcNode and clicked node
        graph.addEdge(drawSrcNode, node.id)
        setDrawSrcNode(null)
      }
      return
    }
    // Ctrl-click on Windows/Linux, Cmd-click on macOS (where Ctrl-click is
    // the context-menu gesture).
    if (event.ctrlKey || event.metaKey) {
      graph.toggleNeighborhoodColor(node.id)
      return
    }
    // Shift-click adds or removes a loop (looped zero forcing and the loop
    // analysis use these).
    if (event.shiftKey) {
      graph.forcing.toggleLoopedVertex(node.id)
      return
    }
    graph.toggleNodeColor(node.id)
  }, [graph.drawMode, graph.addEdge, graph.removeNode, graph.toggleNeighborhoodColor, graph.toggleNodeColor, graph.forcing.toggleLoopedVertex, drawSrcNode])

  const handleBackgroundClick = useCallback((event) => {
    if (!graph.drawMode) return
    const clickCoords = extractBackgroundClickCoords(event)
    const pos = fgRef.current
      ? fgRef.current.screen2GraphCoords(clickCoords?.x, clickCoords?.y)
      : null
    graph.addNode(pos)
  }, [extractBackgroundClickCoords, graph.drawMode, graph.addNode])

  // Weighted rules (transmission, bounded chains) show each vertex's weight.
  const getNodeLabelText = useCallback(id => {
    const weight = graph.forcing.weights ? formatWeight(graph.forcing.variantId, graph.forcing.weights[id]) : ''
    return weight ? `${ id } (w=${ weight })` : `${ id }`
  }, [graph.forcing.variantId, graph.forcing.weights])

  const analysisHighlightedNodes = useMemo(
    () => new Set(graph.analysis.highlightedSet),
    [graph.analysis.highlightedSet],
  )

  const loopedVertices = graph.forcing.loopedVertices

  // Edges used by the last step's forces are drawn highlighted.
  const lastForceEdges = useMemo(() => new Set(
    graph.forcing.lastForces.map(([u, x]) => (u < x ? `${ u }-${ x }` : `${ x }-${ u }`)),
  ), [graph.forcing.lastForces])
  const endpointId = end => (end && typeof end === 'object' ? end.id : end)
  const isForceEdge = useCallback(link => {
    const a = endpointId(link.source)
    const b = endpointId(link.target)
    return lastForceEdges.has(a < b ? `${ a }-${ b }` : `${ b }-${ a }`)
  }, [lastForceEdges])

  const nodeCanvasObject = useCallback(({ x, y, id }, context) => {
    if (graph.drawMode && drawSrcNode === id) {
      // Draw a distinct selection ring in draw mode
      paintRing({ x, y }, context, theme.palette.secondary.main)
    } else if (analysisHighlightedNodes.has(id)) {
      paintRing({ x, y }, context, theme.palette.secondary.main)
    } else if (highlightedNodes.has(id)) {
      paintRing({ x, y }, context)
    }
    const isLooped = loopedVertices.has(id)
    context.fillStyle = graph.coloredNodes.has(id)
      ? graph.settings.color
      : '#fff'
    context.beginPath()
    context.arc(x, y, graph.settings.nodeSize, 0, 2 * Math.PI, false)
    // Looped vertices (those carrying a loop in the selected loop
    // configuration for looped zero forcing) get a thicker, distinctly
    // coloured border so they remain visually distinguishable at a glance.
    context.lineWidth = isLooped ? 3 : 1
    context.strokeStyle = isLooped ? theme.palette.warning.main : theme.palette.grey[800]
    context.stroke()
    context.fill()
    if (isLooped) {
      // Small loop glyph in the upper-right of the node, echoing the
      // self-loop notation used for looped zero forcing.
      context.beginPath()
      context.arc(x + graph.settings.nodeSize, y - graph.settings.nodeSize, 2.5, 0, 2 * Math.PI, false)
      context.fillStyle = theme.palette.warning.main
      context.fill()
    }
    if (graph.settings.showLabels) {
  const labelText = getNodeLabelText(id)
  context.font = '11px Sans-Serif'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  
  const textWidth = context.measureText(labelText).width + 8

  // Save previous canvas state so changes don't bleed into other nodes
  context.save() 
  
  // Set desired opacity for the label (e.g., 0.5 for 50% opacity)
  context.globalAlpha = 0.5 

  // Draw background box
  context.fillStyle = theme.palette.background.paper
  context.fillRect(x - (textWidth / 2), y + graph.settings.nodeSize + 3, textWidth, 14)

  // Draw label text
  context.fillStyle = theme.palette.text.primary
  context.fillText(labelText, x, y + graph.settings.nodeSize + 10)

  // Restore canvas alpha state back to 1.0 for the next items
  context.restore() 
}
  }, [analysisHighlightedNodes, graph.coloredNodes, graph.settings, graph.drawMode, drawSrcNode, highlightedNodes, loopedVertices, theme.palette, getNodeLabelText])

  const nodePaint = ({ x, y }, color, context) => {
    context.fillStyle = color
    context.beginPath()
    context.arc(x, y, graph.settings.nodeSize, 0, 2 * Math.PI, false)
    context.fill()
  }

  useEffect(() => {
    if (!fgRef.current) {
      return
    }
    const handleKeyPress = event => {
      if (event.key !== 'f' && event.key !== 'F') return
      if (event.ctrlKey || event.metaKey || event.altKey) return
      // Don't hijack the key while someone is typing (graph6 box, alpha/beta
      // fields, etc.).
      const target = event.target
      const tag = target?.tagName
      if (target?.isContentEditable || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      fitToScreen(250)
    }
    window.addEventListener('keydown', handleKeyPress)
    return () => window.removeEventListener('keydown', handleKeyPress)
  }, [fgRef.current, fitToScreen])

  // Reheat simulation whenever nodes or edges change in draw mode so newly
  // added nodes animate into a visible position.
  useEffect(() => {
    if (graph.drawMode) {
      requestReheat()
    }
  }, [graph.drawMode, nodes, edges, requestReheat])

  const graphData = useMemo(() => ({ nodes, links: edges }), [nodes, edges])

  return (
    <ForceGraph2D
      ref={ fgRef }
      height={ height }
      width={ width }
      graphData={ graphData }
      enablePointerInteraction={ true }
      nodePointerAreaPaint={ nodePaint }
      nodeCanvasObject={ nodeCanvasObject }
      onNodeClick={ handleClickNode }
      onNodeHover={ graph.drawMode ? undefined : handleHoverNode }
      onNodeDrag={ graph.drawMode ? undefined : handleHoverNode }
      onBackgroundClick={ handleBackgroundClick }
      linkColor={ link => (isForceEdge(link) ? theme.palette.secondary.main : theme.palette.grey[500]) }
      linkWidth={ link => (isForceEdge(link) ? 4 : 2) }
      nodeLabel={ node => graph.settings.showLabels ? getNodeLabelText(node.id) : '' }
      autoPauseRedraw={ false }
      cooldownTicks={ continuousRedrawEnabled ? Infinity : 0 }
    />
  )
}

Graph.propTypes = {
  nodes: PropTypes.array.isRequired,
  edges: PropTypes.array.isRequired,
  height: PropTypes.number.isRequired,
  width: PropTypes.number.isRequired,
  getBottomInset: PropTypes.func,
}
