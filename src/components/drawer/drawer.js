import { useEffect, useMemo, useRef, useState } from 'react'
import PropTypes from 'prop-types'
import {
  Box,
  CardContent,
  IconButton,
  Stack,
  Tab,
  Tabs,
  Typography,
  useTheme,
} from '@mui/material'
import {
  Close as CloseDrawerIcon,
  ExpandLess as ExpandSheetIcon,
  ExpandMore as ShrinkSheetIcon,
} from '@mui/icons-material'
import { ComputationPanel } from '../computation-panel'
import { MatrixEditor } from './matrix-editor'
import { SettingsForm } from './settings-form'
import { About } from './about'
import { Instructions } from './instructions'

const tabs = [
  {
    id: 'analysis',
    label: 'Analysis',
    Component: ComputationPanel,
  },
  {
    id: 'instructions',
    label: 'Instructions',
    Component: Instructions,
  },
  {
    id: 'matrix',
    label: 'Generate Graph',
    Component: MatrixEditor,
  },
  {
    id: 'settings',
    label: 'Settings',
    Component: SettingsForm,
  },
  {
    id: 'about',
    label: 'About',
    Component: About,
  },
]

function TabPanel(props) {
  const { children, value, index, ...other } = props

  return (
    <div
      role="tabpanel"
      hidden={ value !== index }
      id={ `analysis-tabpanel-${ index }` }
      aria-labelledby={ `analysis-tab-${ index }` }
      style={{ padding: '1rem' }}
      { ...other }
    >
      { value === index && children }
    </div>
  )
}

TabPanel.propTypes = {
  children: PropTypes.node,
  index: PropTypes.number.isRequired,
  value: PropTypes.number.isRequired,
}

// Pixels the sheet may follow the finger past its resting place while dragged.
const SHEET_DRAG_LIMIT = 400

export const Drawer = ({ analysisPanel, panelRef, onSheetSettled }) => {
  const theme = useTheme()
  const [currentTab, setCurrentTab] = useState(0)
  const [resizing, setResizing] = useState(false)
  const [dragDy, setDragDy] = useState(null)
  const dragStartRef = useRef(null)
  const sheet = analysisPanel.phone

  useEffect(() => {
    if (!analysisPanel.drawerOpen) {
      return undefined
    }

    const handleKeyDown = event => {
      if (event.key === 'Escape') {
        analysisPanel.closeDrawer()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [analysisPanel])

  useEffect(() => {
    if (!resizing || analysisPanel.overlay) {
      return undefined
    }

    const handlePointerMove = event => {
      analysisPanel.setDrawerWidth(window.innerWidth - event.clientX)
    }
    const handlePointerUp = () => setResizing(false)

    window.addEventListener('mousemove', handlePointerMove)
    window.addEventListener('mouseup', handlePointerUp)

    return () => {
      window.removeEventListener('mousemove', handlePointerMove)
      window.removeEventListener('mouseup', handlePointerUp)
    }
  }, [analysisPanel, resizing])

  const handleClickTab = (event, newTab) => {
    setCurrentTab(newTab)
  }

  // A drag that starts on a button in the header is left to the button.
  const handleHandleDown = event => {
    if (event.target.closest && event.target.closest('button')) {
      return
    }
    dragStartRef.current = { y: event.clientY, moved: false }
    if (event.currentTarget.setPointerCapture) {
      event.currentTarget.setPointerCapture(event.pointerId)
    }
  }
  const handleHandleMove = event => {
    if (!dragStartRef.current) {
      return
    }
    const dy = event.clientY - dragStartRef.current.y
    if (Math.abs(dy) > 4) {
      dragStartRef.current.moved = true
    }
    if (dragStartRef.current.moved) {
      setDragDy(Math.max(-SHEET_DRAG_LIMIT, Math.min(SHEET_DRAG_LIMIT, dy)))
    }
  }
  const handleHandleUp = event => {
    const start = dragStartRef.current
    dragStartRef.current = null
    setDragDy(null)
    if (!start) {
      return
    }
    if (start.moved) {
      analysisPanel.dragSheet(event.clientY - start.y)
    } else if (event.currentTarget.getAttribute('role') === 'button') {
      analysisPanel.toggleSheetSize()
    }
  }
  const handleHandleCancel = () => {
    dragStartRef.current = null
    setDragDy(null)
  }

  // On a phone the panel is a bottom sheet over the lower part of the
  // canvas; the graph is fitted into the space above it (see App).
  const sheetDragging = dragDy !== null
  const sheetSx = {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 12,
    boxSizing: 'border-box',
    backgroundColor: theme.palette.background.paper,
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    width: '100%',
    // While the half sheet is dragged up it grows with the finger.
    height: analysisPanel.sheetSize === 'full'
      ? 'calc(100% - 2.5rem)'
      : (sheetDragging && dragDy < 0 ? `calc(50% + ${ -dragDy }px)` : '50%'),
    maxHeight: 'calc(100% - 2.5rem)',
    p: 0,
    display: 'flex',
    flexDirection: 'column',
    minHeight: 0,
    overflow: 'hidden',
    boxShadow: analysisPanel.drawerOpen ? 12 : 0,
    transform: analysisPanel.drawerOpen
      ? `translateY(${ sheetDragging ? Math.max(dragDy, 0) : 0 }px)`
      : 'translateY(100%)',
    pointerEvents: analysisPanel.drawerOpen ? 'auto' : 'none',
    transition: sheetDragging ? 'none' : theme.transitions.create(['transform', 'height', 'box-shadow'], {
      duration: theme.transitions.duration.enteringScreen,
    }),
  }

  const panelWidth = useMemo(() => (
    analysisPanel.overlay
      ? `min(${ analysisPanel.drawerWidth }px, calc(100vw - 2rem))`
      : `${ analysisPanel.drawerWidth }px`
  ), [analysisPanel.drawerWidth, analysisPanel.overlay])

  return (
    <>
      <Box
        onClick={ analysisPanel.closeDrawer }
        aria-hidden="true"
        sx={{
          display: analysisPanel.overlay && analysisPanel.drawerOpen && !sheet ? 'block' : 'none',
          position: 'absolute',
          inset: 0,
          zIndex: 2,
          backgroundColor: '#0006',
        }}
      />

      <CardContent
        component="aside"
        id="analysis-panel"
        ref={ panelRef }
        aria-hidden={ !analysisPanel.drawerOpen }
        aria-labelledby="analysis-panel-title"
        onTransitionEnd={ event => {
          if (sheet && onSheetSettled && event.target === event.currentTarget
            && (event.propertyName === 'transform' || event.propertyName === 'height')) {
            onSheetSettled()
          }
        } }
        sx={ sheet ? sheetSx : {
          position: analysisPanel.overlay ? 'absolute' : 'relative',
          top: 0,
          right: 0,
          bottom: 0,
          zIndex: 3,
          boxSizing: 'border-box',
          backgroundColor: theme.palette.background.paper,
          borderLeft: analysisPanel.drawerOpen ? `1px solid ${ theme.palette.divider }` : '1px solid transparent',
          width: analysisPanel.drawerOpen ? panelWidth : 0,
          maxWidth: '100%',
          p: 0,
          display: 'flex',
          flexDirection: 'column',
          minHeight: 0,
          height: '100%',
          overflow: 'hidden',
          boxShadow: analysisPanel.overlay && analysisPanel.drawerOpen ? 12 : 0,
          transform: analysisPanel.drawerOpen ? 'translateX(0)' : 'translateX(100%)',
          opacity: analysisPanel.drawerOpen ? 1 : 0,
          pointerEvents: analysisPanel.drawerOpen ? 'auto' : 'none',
          transition: theme.transitions.create(['transform', 'width', 'opacity', 'border-color'], {
            duration: theme.transitions.duration.enteringScreen,
          }),
        } }
      >
        {
          analysisPanel.drawerOpen && !analysisPanel.overlay && (
            <Box
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize analysis panel"
              onMouseDown={ event => {
                event.preventDefault()
                setResizing(true)
              } }
              sx={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: 0,
                width: 10,
                transform: 'translateX(-50%)',
                cursor: 'col-resize',
                zIndex: 4,
              }}
            />
          )
        }

        {
          sheet && (
            // Drag handle: drag up for full height, down for half height or
            // to close; a tap switches between half and full height.
            <Box
              role="button"
              tabIndex={ 0 }
              aria-label={ analysisPanel.sheetSize === 'full' ? 'Shrink analysis panel' : 'Expand analysis panel' }
              onPointerDown={ handleHandleDown }
              onPointerMove={ handleHandleMove }
              onPointerUp={ handleHandleUp }
              onPointerCancel={ handleHandleCancel }
              onKeyDown={ event => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  analysisPanel.toggleSheetSize()
                }
              } }
              sx={{
                flexShrink: 0,
                display: 'flex',
                justifyContent: 'center',
                pt: 1,
                pb: 0.5,
                cursor: 'grab',
                touchAction: 'none',
              }}
            >
              <Box sx={{ width: 40, height: 5, borderRadius: 3, backgroundColor: theme.palette.text.secondary, opacity: 0.6 }} />
            </Box>
          )
        }

        <Stack
          direction="row"
          alignItems="center"
          justifyContent="space-between"
          onPointerDown={ sheet ? handleHandleDown : undefined }
          onPointerMove={ sheet ? handleHandleMove : undefined }
          onPointerUp={ sheet ? handleHandleUp : undefined }
          onPointerCancel={ sheet ? handleHandleCancel : undefined }
          sx={{
            px: 2,
            py: sheet ? 0.5 : 1.5,
            borderBottom: `1px solid ${ theme.palette.divider }`,
            flexShrink: 0,
            touchAction: sheet ? 'none' : undefined,
          }}
        >
          <Typography id="analysis-panel-title" variant={ sheet ? 'subtitle1' : 'h6' } color="text.primary">
            Analysis & tools
          </Typography>
          <Stack direction="row" spacing={ 0.5 }>
            {
              sheet && (
                <IconButton
                  size="small"
                  onClick={ analysisPanel.toggleSheetSize }
                  aria-label={ analysisPanel.sheetSize === 'full' ? 'Shrink analysis panel' : 'Expand analysis panel' }
                >
                  { analysisPanel.sheetSize === 'full' ? <ShrinkSheetIcon fontSize="small" /> : <ExpandSheetIcon fontSize="small" /> }
                </IconButton>
              )
            }
            <IconButton
              size="small"
              onClick={ analysisPanel.closeDrawer }
              aria-label="Close analysis panel"
            >
              <CloseDrawerIcon fontSize="small" />
            </IconButton>
          </Stack>
        </Stack>

        <Tabs
          aria-label="analysis tabs"
          value={ currentTab }
          onChange={ handleClickTab }
          variant="scrollable"
          sx={{
            flexShrink: 0,
            px: 1,
            borderBottom: `1px solid ${ theme.palette.divider }`,
          }}
        >
          {
            tabs.map((tab, index) => (
              <Tab
                id={ `analysis-tab-${ index }` }
                aria-controls={ `analysis-tabpanel-${ index }` }
                label={ tab.label }
                key={ `tab-label-${ tab.label }` }
              />
            ))
          }
        </Tabs>
        <Box sx={{ minHeight: 0, flex: 1, overflowY: 'auto', WebkitOverflowScrolling: 'touch' }}>
          {
            tabs.map(({ Component, ...tab }, i) => (
              <TabPanel value={ currentTab } index={ i } key={ `tab-${ tab.label }` }>
                <Component analysisPanel={ analysisPanel } />
              </TabPanel>
            ))
          }
        </Box>
      </CardContent>
    </>
  )
}

Drawer.propTypes = {
  analysisPanel: PropTypes.shape({
    closeDrawer: PropTypes.func.isRequired,
    drawerOpen: PropTypes.bool.isRequired,
    drawerWidth: PropTypes.number.isRequired,
    overlay: PropTypes.bool.isRequired,
    phone: PropTypes.bool,
    sheetSize: PropTypes.string,
    dragSheet: PropTypes.func,
    toggleSheetSize: PropTypes.func,
    setDrawerWidth: PropTypes.func.isRequired,
  }).isRequired,
  panelRef: PropTypes.oneOfType([PropTypes.func, PropTypes.object]),
  onSheetSettled: PropTypes.func,
}
