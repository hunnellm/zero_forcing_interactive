import { useMemo, useState } from 'react'
import PropTypes from 'prop-types'
import {
  Box,
  Button,
  IconButton,
  Menu,
  MenuItem,
  Stack,
  TextField,
  Tooltip,
  Typography,
  useTheme,
} from '@mui/material'
import {
  CheckCircle as CheckIcon,
  Circle as CircleIcon,
  Pause as PauseIcon,
  PlayArrow as PlayIcon,
  Undo as ResetIcon,
  SkipPrevious as StepBackIcon,
  SkipNext as StepIcon,
} from '@mui/icons-material'
import { useGraph } from './graph'
import { useApp } from '../context'
import { formatWeight } from '../lib/engine/index'

const MAX_LISTED_FORCES = 8

const formatForce = ([u, x]) => `${ u } → ${ x }`

// One input for each numeric parameter of the selected variant.
const ParamInputs = ({ forcing }) => (
  <>
    {
      forcing.variant.params.filter(param => param.kind !== 'vertices').map(param => (
        <TextField
          key={ param.key }
          label={ param.label }
          type="number"
          size="small"
          value={ forcing.paramInputs[param.key] ?? param.default }
          onChange={ event => forcing.setParamInput(param.key, event.target.value) }
          inputProps={{
            min: param.min,
            max: Number.isFinite(param.max) ? param.max : undefined,
            step: param.kind === 'real' ? param.step : 1,
          }}
          helperText={ `${ forcing.params[param.key] }` !== `${ forcing.paramInputs[param.key] ?? param.default }`
            ? `Using ${ forcing.params[param.key] }`
            : undefined }
          sx={{ width: param.label.length > 3 ? 110 : 80 }}
        />
      ))
    }
  </>
)

ParamInputs.propTypes = { forcing: PropTypes.object.isRequired }

export const Colorbar = ({ barRef }) => {
  const theme = useTheme()
  const { compact } = useApp()
  const { colorStep, stepBack, canStepBack, graph } = useGraph()
  const { forcing } = graph
  const [forceMenuAnchor, setForceMenuAnchor] = useState(null)
  const weightOf = vertex => (forcing.weights ? formatWeight(forcing.variantId, forcing.weights[vertex]) : '')

  const handleStep = event => {
    if (forcing.choosesForces) {
      setForceMenuAnchor(event.currentTarget)
      return
    }
    colorStep()
  }

  let statusLine = null
  if (forcing.playMessage) {
    statusLine = forcing.playMessage
  } else if (forcing.variantId === 'looped') {
    statusLine = 'Shift-click a vertex to add or remove its loop.'
  } else if (forcing.lastForces.length > 0) {
    const listed = forcing.lastForces.slice(0, MAX_LISTED_FORCES).map(formatForce).join(', ')
    const more = forcing.lastForces.length - MAX_LISTED_FORCES
    statusLine = `Last step: ${ listed }${ more > 0 ? ` and ${ more } more` : '' }`
  }

  const conditionalStyles = useMemo(() => compact ? ({
      bottom: 0,
      left: 0,
      width: '100%',
      borderRadius: 0,
    }) : ({
      bottom: '2rem',
      left: '2rem',
      width: 'calc(100% - 4rem)',
      borderRadius: theme.shape.borderRadius / 2,  
    }), [compact])

  if (graph.drawMode) {
    return (
      <Box ref={ barRef } sx={{
        position: 'absolute',
        boxSizing: 'border-box',
        backgroundColor: theme.palette.background.paper,
        transition: 'filter 250ms',
        filter: 'opacity(0.8)',
        '&:hover': { filter: 'opacity(1.0)' },
        padding: theme.spacing(2),
        zIndex: 9,
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        pointerEvents: 'none',
        ...conditionalStyles,
      }}>
        <Typography color="text.secondary" variant="body2">
          Draw mode: click the canvas to add a node · click a node then another to add an edge · double-click a node to delete it
        </Typography>
      </Box>
    )
  }

  const progress = (
    <Stack spacing={ 1 } direction="row" alignItems="center">
      <Box sx={{ width: compact ? '24px' : '35px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {
          forcing.complete && graph.nodes.length > 0 ? (
            <Tooltip title="All Nodes are Colored!" placement="bottom">
              <CheckIcon sx={{ color: theme.palette.text.primary }} fontSize={ compact ? 'small' : 'medium' } />
            </Tooltip>
          ) : <CircleIcon sx={{ color: theme.palette.text.secondary }} fontSize="small" />
        }
      </Box>
      <Typography
        component={ Stack }
        justifyContent="center"
        color="text.primary"
        variant={ compact ? 'body2' : 'body1' }
        noWrap={ compact }
      >
        {
          compact
            ? `${ graph.coloredNodes.size } of ${ graph.nodes.length } colored`
            : `${ graph.coloredNodes.size } of ${ graph.nodes.length } colored nodes`
        }
      </Typography>
    </Stack>
  )

  // On a phone the description under the field is left out; it would take
  // three lines of a small screen.
  const variantField = (
    <TextField
      select
      label="Variant"
      size="small"
      value={ forcing.variantId }
      onChange={ event => forcing.setVariantId(event.target.value) }
      helperText={ compact ? undefined : forcing.variant.description }
      FormHelperTextProps={{ sx: { maxWidth: 260 } }}
      sx={ compact ? { flex: 1, minWidth: 0 } : { minWidth: 230 } }
    >
      {
        forcing.variants.map(variant => (
          <MenuItem key={ variant.id } value={ variant.id }>{ variant.label }</MenuItem>
        ))
      }
    </TextField>
  )

  const controls = (
    <Stack spacing={ compact ? 0.5 : 2 } direction="row" alignItems={ compact ? 'center' : undefined }>
      <Tooltip title="Reset Coloring" placement="top">
        <Stack justifyContent="center">
          <IconButton
            color="primary"
            size="small"
            onClick={ graph.uncolorAllNodes }
            disabled={ graph.coloredNodes.size === 0 }
            aria-label="Reset coloring"
          ><ResetIcon fontSize="small" /></IconButton>
        </Stack>
      </Tooltip>
      <Tooltip title="Step Back" placement="top">
        <Stack justifyContent="center">
          <IconButton
            color="primary"
            size="small"
            onClick={ stepBack }
            disabled={ !canStepBack }
            aria-label="Step back"
          ><StepBackIcon fontSize="small" /></IconButton>
        </Stack>
      </Tooltip>
      <Tooltip
        title={ forcing.playing
          ? 'Pause'
          : (forcing.choosesForces ? 'Play an order of forces that colors every vertex' : 'Play to the end') }
        placement="top"
      >
        <Stack justifyContent="center">
          <IconButton
            color="primary"
            size="small"
            onClick={ forcing.playing ? forcing.pause : forcing.play }
            disabled={ !forcing.playing && forcing.complete }
            aria-label={ forcing.playing ? 'Pause' : 'Play' }
          >{ forcing.playing ? <PauseIcon fontSize="small" /> : <PlayIcon fontSize="small" /> }</IconButton>
        </Stack>
      </Tooltip>
      <Tooltip
        title={ forcing.choosesForces ? 'Choose a force to perform' : 'Apply Coloring Rule' }
        placement="top"
      >
        <span>
          <Button
            variant="contained"
            color="primary"
            endIcon={ <StepIcon /> }
            onClick={ handleStep }
            disabled={ forcing.playing || (forcing.choosesForces && forcing.availableForces.length === 0) }
            sx={{ padding: compact ? '0.4rem 0.9rem' : '1rem' }}
          >Step</Button>
        </span>
      </Tooltip>
      <Menu
        anchorEl={ forceMenuAnchor }
        open={ Boolean(forceMenuAnchor) }
        onClose={ () => setForceMenuAnchor(null) }
      >
        {
          forcing.availableForces.map(force => (
            <MenuItem
              key={ formatForce(force) }
              onClick={ () => {
                setForceMenuAnchor(null)
                forcing.chooseForce(force)
              } }
            >
              { formatForce(force) }
              { weightOf(force[0]) && (
                <Typography component="span" variant="body2" color="text.secondary" sx={{ ml: 1 }}>
                  (gives weight { Number(weightOf(force[0])) - 1 })
                </Typography>
              ) }
            </MenuItem>
          ))
        }
      </Menu>
    </Stack>
  )

  const status = statusLine && (
    <Typography
      variant={ compact ? 'caption' : 'body2' }
      color={ forcing.playMessage ? 'warning.main' : 'text.secondary' }
    >
      { statusLine }
    </Typography>
  )

  return (
    <Box ref={ barRef } sx={{
      position: 'absolute',
      boxSizing: 'border-box',
      backgroundColor: theme.palette.background.paper,
      transition: 'filter 250ms',
      // A phone has no hover to bring the bar to full strength.
      filter: compact ? 'none' : 'opacity(0.8)',
      '&:hover': {
        filter: 'opacity(1.0)',
      },
      padding: compact ? theme.spacing(1, 1.5) : theme.spacing(2),
      zIndex: 9,
      display: 'flex',
      alignItems: 'stretch',
      ...conditionalStyles,
    }}>
      {
        compact ? (
          // Two rows on a phone: the variant, then progress beside the
          // step controls.
          <Stack spacing={ 1 } sx={{ width: '100%' }}>
            <Stack spacing={ 1 } direction="row" alignItems="flex-start">
              { variantField }
              <ParamInputs forcing={ forcing } />
            </Stack>
            <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={ 1 }>
              { progress }
              { controls }
            </Stack>
            { status }
          </Stack>
        ) : (
          <Stack spacing={ 1 } sx={{ width: '100%' }}>
            <Stack
              spacing={ 1.5 }
              sx={{ width: '100%' }}
              direction="row"
              justifyContent="space-between"
              alignItems="center"
            >
              { progress }

              <Stack spacing={ 1.5 } direction="row" alignItems="center" flexWrap="wrap">
                {/* The description sits under the field, not in a tooltip, so it
                    never covers the open menu. */}
                { variantField }
                <ParamInputs forcing={ forcing } />
              </Stack>

              { controls }
            </Stack>
            { status }
          </Stack>
        )
      }
    </Box>
  )
}

Colorbar.propTypes = { barRef: PropTypes.oneOfType([PropTypes.func, PropTypes.object]) }
