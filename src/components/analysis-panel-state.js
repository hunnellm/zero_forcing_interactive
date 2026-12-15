import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

export const ANALYSIS_PANEL_STORAGE_KEYS = {
  open: 'analysis-panel-open',
  width: 'analysis-panel-width',
  expandedCard: 'analysis-panel-expanded-card',
}

export const ANALYSIS_DRAWER_MIN_WIDTH = 320
export const ANALYSIS_DRAWER_DEFAULT_WIDTH = 380
export const ANALYSIS_DRAWER_MAX_WIDTH_RATIO = 0.45
export const ANALYSIS_DRAWER_OVERLAY_BREAKPOINT = 900
// Widths below this count as a phone (the same width as the app's compact
// layout in context.js).
export const PHONE_BREAKPOINT = 600

export const ANALYSIS_CARD_KEYS = {
  VALUE: 'value',
  MINIMUM_SETS: 'minimum-sets',
  LOOP: 'loop',
}

const getStorage = storage => storage || (typeof window !== 'undefined' ? window.localStorage : null)

export const readAnalysisPanelPreference = (storage, key, fallbackValue) => {
  try {
    const target = getStorage(storage)
    if (!target) {
      return fallbackValue
    }
    const value = target.getItem(key)
    return value === null ? fallbackValue : JSON.parse(value)
  } catch (error) {
    console.log(error)
    return fallbackValue
  }
}

export const writeAnalysisPanelPreference = (storage, key, value) => {
  try {
    const target = getStorage(storage)
    if (target) {
      target.setItem(key, JSON.stringify(value))
    }
  } catch (error) {
    console.log(error)
  }
  return value
}

export const clampAnalysisDrawerWidth = (value, viewportWidth = 0) => {
  const numericValue = Number(value)
  const fallbackMaxWidth = ANALYSIS_DRAWER_MIN_WIDTH
  const calculatedMaxWidth = Number.isFinite(viewportWidth) && viewportWidth > 0
    ? Math.max(ANALYSIS_DRAWER_MIN_WIDTH, Math.floor(viewportWidth * ANALYSIS_DRAWER_MAX_WIDTH_RATIO))
    : fallbackMaxWidth

  if (!Number.isFinite(numericValue)) {
    return Math.min(ANALYSIS_DRAWER_DEFAULT_WIDTH, calculatedMaxWidth)
  }

  return Math.min(Math.max(Math.round(numericValue), ANALYSIS_DRAWER_MIN_WIDTH), calculatedMaxWidth)
}

export const isAnalysisDrawerOverlay = viewportWidth => viewportWidth < ANALYSIS_DRAWER_OVERLAY_BREAKPOINT

export const isPhoneViewport = viewportWidth => viewportWidth > 0 && viewportWidth < PHONE_BREAKPOINT

// On a phone the panel would cover the graph, so it starts closed whatever was
// stored; elsewhere the stored choice wins.
export const getInitialDrawerOpen = (viewportWidth, storedOpen) => (
  isPhoneViewport(viewportWidth) ? false : storedOpen
)

// The phone bottom sheet sits at half height or nearly full height.
export const SHEET_SIZES = {
  HALF: 'half',
  FULL: 'full',
}
export const SHEET_DRAG_THRESHOLD = 48

// Where the bottom sheet goes after the user drags its handle by dy pixels
// (negative is up): up opens it to full height, down goes from full to half
// and from half to closed, and a short drag leaves it where it was.
export const getSheetStateAfterDrag = (size, dy, threshold = SHEET_DRAG_THRESHOLD) => {
  if (dy <= -threshold) {
    return { open: true, size: SHEET_SIZES.FULL }
  }
  if (dy >= threshold) {
    return size === SHEET_SIZES.FULL
      ? { open: true, size: SHEET_SIZES.HALF }
      : { open: false, size: SHEET_SIZES.HALF }
  }
  return { open: true, size }
}

export const getNextExpandedAnalysisCard = (expandedCard, cardKey) => (
  expandedCard === cardKey ? null : cardKey
)

export const useAnalysisPanelState = () => {
  const [viewportWidth, setViewportWidth] = useState(() => (
    typeof window === 'undefined' ? 0 : window.innerWidth
  ))
  const [drawerOpen, setDrawerOpen] = useState(() => getInitialDrawerOpen(
    typeof window === 'undefined' ? 0 : window.innerWidth,
    readAnalysisPanelPreference(null, ANALYSIS_PANEL_STORAGE_KEYS.open, true),
  ))
  const [storedDrawerWidth, setStoredDrawerWidth] = useState(() => (
    readAnalysisPanelPreference(null, ANALYSIS_PANEL_STORAGE_KEYS.width, ANALYSIS_DRAWER_DEFAULT_WIDTH)
  ))
  const [expandedCard, setExpandedCard] = useState(() => (
    readAnalysisPanelPreference(null, ANALYSIS_PANEL_STORAGE_KEYS.expandedCard, null)
  ))
  const [sheetSize, setSheetSize] = useState(SHEET_SIZES.HALF)
  const scrollPositionsRef = useRef({})

  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined
    }

    const handleResize = () => setViewportWidth(window.innerWidth)

    handleResize()
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  useEffect(() => {
    writeAnalysisPanelPreference(null, ANALYSIS_PANEL_STORAGE_KEYS.open, drawerOpen)
  }, [drawerOpen])

  useEffect(() => {
    writeAnalysisPanelPreference(null, ANALYSIS_PANEL_STORAGE_KEYS.width, storedDrawerWidth)
  }, [storedDrawerWidth])

  useEffect(() => {
    writeAnalysisPanelPreference(null, ANALYSIS_PANEL_STORAGE_KEYS.expandedCard, expandedCard)
  }, [expandedCard])

  const drawerWidth = useMemo(
    () => clampAnalysisDrawerWidth(storedDrawerWidth, viewportWidth),
    [storedDrawerWidth, viewportWidth],
  )
  const overlay = useMemo(() => isAnalysisDrawerOverlay(viewportWidth), [viewportWidth])
  const phone = useMemo(() => isPhoneViewport(viewportWidth), [viewportWidth])

  // Opening the panel always starts the phone sheet at half height, so the
  // graph stays in view above it.
  const openDrawer = useCallback(() => {
    setSheetSize(SHEET_SIZES.HALF)
    setDrawerOpen(true)
  }, [])
  const closeDrawer = useCallback(() => setDrawerOpen(false), [])
  const toggleDrawer = useCallback(() => {
    if (!drawerOpen) {
      setSheetSize(SHEET_SIZES.HALF)
    }
    setDrawerOpen(!drawerOpen)
  }, [drawerOpen])
  const dragSheet = useCallback(dy => {
    const next = getSheetStateAfterDrag(sheetSize, dy)
    setSheetSize(next.size)
    setDrawerOpen(next.open)
  }, [sheetSize])
  const toggleSheetSize = useCallback(() => {
    setSheetSize(size => (size === SHEET_SIZES.FULL ? SHEET_SIZES.HALF : SHEET_SIZES.FULL))
  }, [])
  const setDrawerWidth = useCallback(width => {
    setStoredDrawerWidth(clampAnalysisDrawerWidth(width, viewportWidth))
  }, [viewportWidth])
  const toggleExpandedCard = useCallback(cardKey => {
    setExpandedCard(current => getNextExpandedAnalysisCard(current, cardKey))
  }, [])
  const rememberScrollPosition = useCallback(cardKey => event => {
    scrollPositionsRef.current[cardKey] = event.currentTarget.scrollTop
  }, [])
  const restoreScrollPosition = useCallback((cardKey, node) => {
    if (node && Number.isFinite(scrollPositionsRef.current[cardKey])) {
      node.scrollTop = scrollPositionsRef.current[cardKey]
    }
  }, [])

  return {
    drawerOpen,
    drawerWidth,
    overlay,
    phone,
    sheetSize,
    viewportWidth,
    expandedCard,
    openDrawer,
    closeDrawer,
    toggleDrawer,
    dragSheet,
    toggleSheetSize,
    setDrawerWidth,
    toggleExpandedCard,
    rememberScrollPosition,
    restoreScrollPosition,
  }
}
