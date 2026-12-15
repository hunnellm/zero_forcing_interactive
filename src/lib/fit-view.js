// Camera for showing every vertex in the part of the canvas that the
// floating control bar doesn't cover.
//
// points: node positions in graph coordinates ({ x, y }).
// margin: how far a drawn vertex reaches past its centre, in graph units
//   ({ side, top, bottom }); the label sits below the vertex, so bottom is
//   larger when labels are shown.
// width, height: canvas size in pixels.
// bottomInset: pixels at the bottom of the canvas hidden by the control bar.
// padding: free pixels kept around the drawing.
//
// Returns { x, y, k }: the graph point to put at the centre of the canvas and
// the zoom, or null when there is nothing to fit.
export const MIN_VISIBLE_HEIGHT = 80

export const fitView = ({ points, margin, width, height, bottomInset = 0, padding = 20 }) => {
  const placed = points.filter(p => Number.isFinite(p.x) && Number.isFinite(p.y))
  if (placed.length === 0 || !(width > 0) || !(height > 0)) {
    return null
  }

  const x0 = Math.min(...placed.map(p => p.x)) - margin.side
  const x1 = Math.max(...placed.map(p => p.x)) + margin.side
  const y0 = Math.min(...placed.map(p => p.y)) - margin.top
  const y1 = Math.max(...placed.map(p => p.y)) + margin.bottom

  // If the bar would leave almost nothing, fit to the whole canvas instead.
  const inset = height - bottomInset - 2 * padding >= MIN_VISIBLE_HEIGHT
    ? Math.max(0, bottomInset)
    : 0
  const visibleWidth = Math.max(1, width - 2 * padding)
  const visibleHeight = Math.max(1, height - inset - 2 * padding)

  const k = Math.min(
    visibleWidth / Math.max(x1 - x0, 1e-9),
    visibleHeight / Math.max(y1 - y0, 1e-9),
  )

  // The canvas centre sits inset / 2 pixels below the centre of the visible
  // area, so move the camera down by that much in graph units.
  return {
    x: (x0 + x1) / 2,
    y: (y0 + y1) / 2 + inset / 2 / k,
    k,
  }
}

// How far a vertex drawn by Graph reaches past its centre (see
// nodeCanvasObject): the highlight ring adds 3, the label box below takes 17.
export const nodeMargin = (nodeSize, showLabels) => ({
  side: nodeSize + 3,
  top: nodeSize + 3,
  bottom: showLabels ? nodeSize + 17 : nodeSize + 3,
})

// Free pixels kept around the drawing. On a phone the drawing is kept a little
// zoomed out (12% of the smaller side, at least 32px), so it doesn't run to
// the edges or up against the control bar; elsewhere 20px.
export const DEFAULT_FIT_PADDING = 20
export const fitPadding = (width, height, phone) => (
  phone && width > 0 && height > 0
    ? Math.max(32, Math.round(0.12 * Math.min(width, height)))
    : DEFAULT_FIT_PADDING
)
