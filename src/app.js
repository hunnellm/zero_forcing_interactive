import { useCallback, useRef } from 'react'
import { Box, useTheme } from '@mui/material'
import ReactResizeDetector from 'react-resize-detector';
import { useApp } from './context'
import { Graph, useGraph } from './components/graph'
import { Toolbar } from './components/toolbar'
import { Colorbar } from './components/colorbar'
import { Drawer } from './components/drawer'

const MIN_DIMENSION = 50

const sanitizeGraphDimension = (value, containerBound) => {
  if (!Number.isFinite(value) || value <= 0 || !Number.isFinite(containerBound) || containerBound <= 0) {
    return 0
  }
  return Math.min(Math.floor(value), Math.floor(containerBound))
}

export const App = () => {
  const theme = useTheme()
  const { graph } = useGraph()
  const { analysisPanel } = useApp()
  const lastGoodSize = useRef(null)
  const containerRef = useRef(null)
  const colorbarRef = useRef(null)
  const panelRef = useRef(null)

  // Pixels at the bottom of the canvas that the control bar covers, or on a
  // phone the open half-height analysis sheet, whichever is taller.
  const getBottomInset = useCallback(() => {
    const container = containerRef.current
    if (!container) {
      return 0
    }
    const bottom = container.getBoundingClientRect().bottom
    const coveredBy = element => (element ? Math.max(0, bottom - element.getBoundingClientRect().top) : 0)
    const sheetCover = analysisPanel.phone && analysisPanel.drawerOpen && analysisPanel.sheetSize !== 'full'
      ? coveredBy(panelRef.current)
      : 0
    return Math.max(coveredBy(colorbarRef.current), sheetCover)
  }, [analysisPanel.phone, analysisPanel.drawerOpen, analysisPanel.sheetSize])

  // Once the phone sheet has finished opening, closing or resizing, fit the
  // graph into the space above it. At full height there is no room, so the
  // camera is left alone.
  const handleSheetSettled = useCallback(() => {
    if (analysisPanel.sheetSize !== 'full') {
      graph.requestFit()
    }
  }, [analysisPanel.sheetSize, graph.requestFit])

  return (
    <Box sx={{
      height: '100%',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'stretch',
      backgroundColor: theme.palette.background.default,
      overflow: 'hidden',
    }}>
      <Toolbar />

      <Box sx={{
        flex: 1,
        minHeight: 0,
        display: 'flex',
        position: 'relative',
        overflow: 'hidden',
      }}>
        <Box ref={ containerRef } sx={{
          flex: 1,
          minWidth: 0,
          minHeight: 0,
          position: 'relative',
        }}>
          <Box sx={{
            width: '100%',
            height: '100%',
            '& > div': {
              width: '100%',
              height: '100%',
            },
          }}>
            <ReactResizeDetector handleWidth handleHeight>
              {
                ({ width, height }) => {
                  // Use the container's actual client size as the bound so the fallback
                  // never exceeds the available middle area (keeping top/bottom controls visible).
                  const el = containerRef.current
                  const containerWidth = el ? el.clientWidth : MIN_DIMENSION
                  const containerHeight = el ? el.clientHeight : MIN_DIMENSION
                  const widthBound = Math.max(MIN_DIMENSION, Math.floor(containerWidth))
                  const heightBound = Math.max(MIN_DIMENSION, Math.floor(containerHeight))
                  const safeWidth = sanitizeGraphDimension(width, widthBound)
                  const safeHeight = sanitizeGraphDimension(height, heightBound)
                  const hasValidSize = safeWidth >= MIN_DIMENSION && safeHeight >= MIN_DIMENSION

                  if (hasValidSize) {
                    lastGoodSize.current = { width: safeWidth, height: safeHeight }
                  }

                  const renderSize = lastGoodSize.current || {
                    width: widthBound,
                    height: heightBound,
                  }

                  return (
                    <Graph
                      width={ renderSize.width }
                      height={ renderSize.height }
                      nodes={ graph.nodes }
                      edges={ graph.edges }
                      getBottomInset={ getBottomInset }
                    />
                  )
                }
              }
            </ReactResizeDetector>
          </Box>

          <Colorbar barRef={ colorbarRef } />
        </Box>

        <Drawer
          analysisPanel={ analysisPanel }
          panelRef={ panelRef }
          onSheetSettled={ handleSheetSettled }
        />
      </Box>

    </Box>
  )
}
