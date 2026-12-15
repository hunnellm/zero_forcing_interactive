import { useState } from 'react'
import {
  AppBar,
  IconButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Stack,
  Tooltip,
  Typography,
  useTheme,
} from '@mui/material'
import {
  Close as CloseDrawerIcon,
  ContentCopy as CopyIcon,
  MoreVert as MoreIcon,
  Settings as SettingsIcon,
  Download as DownloadIcon,
  Code as TikzIcon,
  Edit as DrawIcon,
  Label as LabelIcon,
  Refresh as RedrawIcon,
  RestartAlt as ResetGraphIcon,
} from '@mui/icons-material'
import { useGraph } from './graph'
import { useApp } from '../context'
import { generateTikz } from '../lib/tikz'

export const Toolbar = () => {
  const theme = useTheme()
  const { analysisPanel, compact } = useApp()
  const { graph } = useGraph()
  const [menuAnchor, setMenuAnchor] = useState(null)

  const downloadCanvasPNG = () => {
    if (!graph) { return }
    const canvas = document.querySelector('.force-graph-container > canvas')
    if (!canvas) {
      return
    }
    const link = document.createElement('a')
    link.download = `graph - ${ new Date().toLocaleString()
      .replace(/\//g, '-')
      .replace(/:/g, '-')
      .replace(/,? /g, '_') }.png`
    link.href = canvas.toDataURL('image/png')
    link.click()
  }

  const downloadTikz = () => {
    if (!graph) { return }
    const tikzContent = generateTikz(
      graph.nodes,
      graph.edges,
      graph.coloredNodes,
      graph.settings.color,
    )
    const blob = new Blob([tikzContent], { type: 'text/plain' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.download = 'graph.tex'
    link.href = url
    link.click()
    URL.revokeObjectURL(url)
  }

  const copyGraph6 = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(graph.graph6String).catch(() => {})
    }
  }

  const panelButton = (
    <Tooltip title={ analysisPanel.drawerOpen ? 'Hide analysis panel' : 'Show analysis panel' } placement="bottom">
      <IconButton
        size="small"
        onClick={ analysisPanel.toggleDrawer }
        aria-label={ analysisPanel.drawerOpen ? 'Close analysis panel' : 'Open analysis panel' }
        aria-controls="analysis-panel"
        aria-expanded={ analysisPanel.drawerOpen }
        sx={{ color: analysisPanel.drawerOpen ? theme.palette.primary.main : theme.palette.text.primary }}
      >{ analysisPanel.drawerOpen ? <CloseDrawerIcon /> : <SettingsIcon /> }</IconButton>
    </Tooltip>
  )

  // On a phone the title is short, the graph6 string moves into the menu and
  // the graph tools share one menu, so the bar takes a single line.
  if (compact) {
    const menuItems = [
      {
        key: 'draw',
        label: graph.drawMode ? 'Exit draw mode' : 'Draw graph',
        Icon: DrawIcon,
        selected: graph.drawMode,
        onClick: graph.toggleDrawMode,
      },
      { key: 'reset', label: 'Reset graph', Icon: ResetGraphIcon, onClick: graph.resetGraph },
      { key: 'redraw', label: 'Redraw graph', Icon: RedrawIcon, onClick: graph.triggerManualRedraw },
      {
        key: 'labels',
        label: graph.settings.showLabels ? 'Hide vertex labels' : 'Show vertex labels',
        Icon: LabelIcon,
        selected: graph.settings.showLabels,
        onClick: graph.settings.toggleShowLabels,
      },
      { key: 'png', label: 'Download PNG', Icon: DownloadIcon, onClick: downloadCanvasPNG },
      { key: 'tikz', label: 'Download TikZ (.tex)', Icon: TikzIcon, onClick: downloadTikz },
      { key: 'graph6', label: `Copy graph6: ${ graph.graph6String }`, Icon: CopyIcon, onClick: copyGraph6 },
    ]

    return (
      <AppBar position="static" sx={{ backgroundColor: theme.palette.background.paper, zIndex: 2 }}>
        <Stack
          direction="row"
          alignItems="center"
          justifyContent="space-between"
          sx={{ padding: '0.5rem 0.5rem 0.5rem 1rem' }}
        >
          <Typography
            variant="subtitle1"
            component="div"
            noWrap
            sx={{ color: theme.palette.text.primary, fontWeight: 700, letterSpacing: '0.05em' }}
          >
            Zero Forcing Variants
          </Typography>

          <Stack direction="row" alignItems="center" spacing={ 0.5 }>
            <IconButton
              size="small"
              onClick={ event => setMenuAnchor(event.currentTarget) }
              aria-label="Graph tools"
              aria-haspopup="true"
              aria-controls={ menuAnchor ? 'graph-tools-menu' : undefined }
              sx={{ color: graph.drawMode ? theme.palette.primary.main : theme.palette.text.primary }}
            ><MoreIcon /></IconButton>
            { panelButton }
          </Stack>

          <Menu
            id="graph-tools-menu"
            anchorEl={ menuAnchor }
            open={ Boolean(menuAnchor) }
            onClose={ () => setMenuAnchor(null) }
          >
            {
              menuItems.map(({ key, label, Icon, selected, onClick }) => (
                <MenuItem
                  key={ key }
                  selected={ Boolean(selected) }
                  onClick={ () => {
                    setMenuAnchor(null)
                    onClick()
                  } }
                >
                  <ListItemIcon><Icon fontSize="small" /></ListItemIcon>
                  <ListItemText
                    primary={ label }
                    primaryTypographyProps={{ noWrap: true, sx: { maxWidth: '65vw' } }}
                  />
                </MenuItem>
              ))
            }
          </Menu>
        </Stack>
      </AppBar>
    )
  }

  return (
    <AppBar position="static" sx={{ backgroundColor: theme.palette.background.paper, zIndex: 2 }}>
      <Stack
        direction="row"
        alignItems="center"
        justifyContent="space-between"
        sx={{
          padding: '1.5rem 1rem',
          position: 'relative',
        }}
      >
        <Typography
          variant="h6"
          component="div"
          sx={{ color: theme.palette.text.primary, fontWeight: 700, letterSpacing: '0.05em' }}
        >
          Visualizing Variants of Zero Forcing Processes
        </Typography>

        <Typography
          variant="body2"
          sx={{
            fontFamily: 'monospace',
            color: theme.palette.text.secondary,
            letterSpacing: '0.05em',
            userSelect: 'all',
          }}
        >
          graph6: { graph.graph6String }
        </Typography>

        <Stack spacing={ 1 } direction="row" alignItems="center">
        <Tooltip title={ graph.drawMode ? 'Exit Draw Mode' : 'Draw Graph Mode' } placement="bottom">
          <IconButton
            size="small"
            onClick={ graph.toggleDrawMode }
            sx={{
              color: graph.drawMode ? theme.palette.primary.main : theme.palette.text.primary,
              transition: 'color 250ms',
              '&:hover': { color: theme.palette.primary.main }
            }}
          ><DrawIcon /></IconButton>
        </Tooltip>

        <Tooltip title="Reset Graph" placement="bottom">
          <IconButton
            size="small"
            onClick={ graph.resetGraph }
            sx={{
              color: theme.palette.text.primary,
              transition: 'color 250ms',
              '&:hover': { color: theme.palette.primary.main }
            }}
          ><ResetGraphIcon /></IconButton>
        </Tooltip>

        <Tooltip title="Redraw Graph" placement="bottom">
          <IconButton
            size="small"
            onClick={ graph.triggerManualRedraw }
            sx={{
              color: theme.palette.text.primary,
              transition: 'color 250ms',
              '&:hover': { color: theme.palette.primary.main }
            }}
          ><RedrawIcon /></IconButton>
        </Tooltip>

        <Tooltip title="Download Graph as PNG" placement="bottom">
          <IconButton
            size="small"
            onClick={ downloadCanvasPNG }
            sx={{
              color: theme.palette.text.primary,
              transition: 'color 250ms',
              '&:hover': { color: theme.palette.primary.main }
            }}
          ><DownloadIcon /></IconButton>
        </Tooltip>

        <Tooltip title="Download Graph as TikZ (.tex)" placement="bottom">
          <IconButton
            size="small"
            onClick={ downloadTikz }
            sx={{
              color: theme.palette.text.primary,
              transition: 'color 250ms',
              '&:hover': { color: theme.palette.primary.main }
            }}
          ><TikzIcon /></IconButton>
        </Tooltip>

        <Tooltip title={ graph.settings.showLabels ? 'Hide Vertex Labels' : 'Show Vertex Labels' } placement="bottom">
          <IconButton
            size="small"
            onClick={ graph.settings.toggleShowLabels }
            sx={{
              color: graph.settings.showLabels ? theme.palette.primary.main : theme.palette.text.primary,
              transition: 'color 250ms',
              '&:hover': { color: theme.palette.primary.main }
            }}
          ><LabelIcon /></IconButton>
        </Tooltip>

        { panelButton }
        </Stack>
      </Stack>
    </AppBar>
  )
}
