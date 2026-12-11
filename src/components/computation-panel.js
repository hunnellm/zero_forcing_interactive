import PropTypes from 'prop-types'
import { useState } from 'react'
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  FormControlLabel,
  LinearProgress,
  Stack,
  Switch,
  Typography,
} from '@mui/material'
import {
  ExpandMore as ExpandMoreIcon,
  SkipNext as NextIcon,
  SkipPrevious as PreviousIcon,
} from '@mui/icons-material'
import { useGraph } from './graph'
import { ANALYSIS_CARD_KEYS } from './analysis-panel-state'
import {
  createAnalysisHeaderMeta,
  describeSearchProgress,
  formatCount,
  formatVariantSummary,
} from './computation-panel-shared'
import {
  COMPUTE_STATUS,
  LARGE_SEARCH_VERTICES,
  MAX_LOOP_VERTICES,
  largestSubsetCount,
} from '../lib/forcing-analysis-shared'

const formatVertexSet = vertices => (vertices.length > 0 ? vertices.join(', ') : '∅')

const stopAccordionToggle = callback => event => {
  event.stopPropagation()
  callback()
}

const AnalysisAccordionHeader = ({
  title,
  variantLabel,
  headerMeta,
  computeLabel,
  onCompute,
  onCancel,
  computeDisabled,
}) => (
  <Stack
    direction="row"
    spacing={ 1 }
    alignItems="center"
    justifyContent="space-between"
    flexWrap="wrap"
    sx={{ width: '100%', pr: 1 }}
  >
    <Stack spacing={ 0.75 } sx={{ minWidth: 0, flex: 1 }}>
      <Typography variant="subtitle2">{ title }</Typography>
      <Stack direction="row" spacing={ 0.75 } alignItems="center" flexWrap="wrap">
        <Chip size="small" variant="outlined" label={ variantLabel } />
        { headerMeta.showProgress && <CircularProgress size={ 14 } /> }
        <Chip size="small" color={ headerMeta.statusChip.color } label={ headerMeta.statusChip.label } />
        { headerMeta.showStale && <Chip size="small" color="warning" label="Stale" /> }
        { headerMeta.elapsedLabel && (
          <Typography variant="caption" color="text.secondary">
            { headerMeta.elapsedLabel }
          </Typography>
        ) }
      </Stack>
    </Stack>

    <Stack direction="row" spacing={ 1 } alignItems="center" onClick={ event => event.stopPropagation() }>
      {
        headerMeta.showCancel ? (
          <Button size="small" color="warning" onClick={ stopAccordionToggle(onCancel) }>
            Cancel
          </Button>
        ) : (
          <Button size="small" variant="outlined" onClick={ stopAccordionToggle(onCompute) } disabled={ computeDisabled }>
            { computeLabel }
          </Button>
        )
      }
    </Stack>
  </Stack>
)

AnalysisAccordionHeader.propTypes = {
  title: PropTypes.string.isRequired,
  variantLabel: PropTypes.string.isRequired,
  headerMeta: PropTypes.shape({
    elapsedLabel: PropTypes.string,
    showCancel: PropTypes.bool.isRequired,
    showProgress: PropTypes.bool.isRequired,
    showStale: PropTypes.bool.isRequired,
    statusChip: PropTypes.shape({
      color: PropTypes.string.isRequired,
      label: PropTypes.string.isRequired,
    }).isRequired,
  }).isRequired,
  computeLabel: PropTypes.string.isRequired,
  onCompute: PropTypes.func.isRequired,
  onCancel: PropTypes.func.isRequired,
  computeDisabled: PropTypes.bool,
}

AnalysisAccordionHeader.defaultProps = {
  computeDisabled: false,
}

const MinimumSetsDetails = ({ sets, forcing, loadColoring }) => {
  const result = sets.result
  const progress = describeSearchProgress(sets.progress)
  const orbits = result?.orbits || []
  const orbit = orbits[sets.orbitIndex]
  const activeSet = sets.activeSet

  return (
    <Stack spacing={ 1.25 }>
      <Typography variant="body2" color="text.secondary">
        Uses the variant chosen below the graph. { forcing.variant.description }
      </Typography>

      {
        sets.status === COMPUTE_STATUS.RUNNING && (
          <Stack spacing={ 0.5 }>
            <LinearProgress variant={ progress ? 'determinate' : 'indeterminate' } value={ progress?.percent ?? 0 } />
            <Typography variant="body2" color="text.secondary">
              { progress ? progress.text : 'Finding the symmetries of the graph…' }
            </Typography>
          </Stack>
        )
      }

      { sets.status === COMPUTE_STATUS.ERROR && <Alert severity="error">{ sets.error }</Alert> }
      { sets.status === COMPUTE_STATUS.CANCELLED && <Alert severity="info">Computation cancelled.</Alert> }

      {
        result && result.number === null && (
          <Typography variant="body1">No set of vertices is a forcing set for this variant.</Typography>
        )
      }

      {
        result && result.number !== null && (
          <Stack spacing={ 0.75 }>
            <Typography variant="body1">
              Forcing number: <strong>{ result.number }</strong>
            </Typography>
            <Typography variant="body2" color="text.secondary">
              { formatCount(result.totalSets) } minimum set{ result.totalSets === 1 ? '' : 's' } in { formatCount(orbits.length) } orbit{ orbits.length === 1 ? '' : 's' } under
              the { result.automorphismsComplete ? '' : 'known part of the ' }automorphism group, of order { formatCount(result.automorphismGroupOrder) }.
            </Typography>
            {
              result.truncated && (
                <Alert severity="warning">
                  The search stopped keeping sets after the first { formatCount(result.sets.length) }, so the orbits
                  below cover only those sets. The count of minimum sets is still exact.
                </Alert>
              )
            }
            {
              sets.stale && (
                <Typography variant="body2" color="warning.main">
                  These sets were computed for a different graph or variant. Recompute to refresh them.
                </Typography>
              )
            }
            {
              orbit && (
                <>
                  <Stack direction="row" spacing={ 1 } alignItems="center" flexWrap="wrap">
                    <Button size="small" startIcon={ <PreviousIcon /> } onClick={ sets.previousOrbit } disabled={ sets.orbitIndex <= 0 }>
                      Previous
                    </Button>
                    <Typography variant="body2">
                      Orbit { sets.orbitIndex + 1 } of { orbits.length } ({ orbit.size } set{ orbit.size === 1 ? '' : 's' })
                    </Typography>
                    <Button size="small" endIcon={ <NextIcon /> } onClick={ sets.nextOrbit } disabled={ sets.orbitIndex >= orbits.length - 1 }>
                      Next
                    </Button>
                  </Stack>
                  <FormControlLabel
                    control={ <Switch size="small" checked={ sets.showWholeOrbit } onChange={ event => sets.setShowWholeOrbit(event.target.checked) } /> }
                    label="Step through the whole orbit"
                  />
                  {
                    sets.showWholeOrbit && sets.orbitMembers.length > 0 && (
                      <Stack direction="row" spacing={ 1 } alignItems="center" flexWrap="wrap">
                        <Button size="small" startIcon={ <PreviousIcon /> } onClick={ sets.previousMember } disabled={ sets.memberIndex <= 0 }>
                          Previous
                        </Button>
                        <Typography variant="body2">
                          Set { sets.memberIndex + 1 } of { sets.orbitMembers.length }
                        </Typography>
                        <Button
                          size="small"
                          endIcon={ <NextIcon /> }
                          onClick={ sets.nextMember }
                          disabled={ sets.memberIndex >= sets.orbitMembers.length - 1 }
                        >
                          Next
                        </Button>
                      </Stack>
                    )
                  }
                  <Typography variant="body2">
                    Set: <strong>{ `{${ formatVertexSet(activeSet) }}` }</strong>
                  </Typography>
                  <Stack direction="row" spacing={ 1 }>
                    <Button size="small" variant="outlined" onClick={ () => loadColoring(activeSet) } disabled={ sets.stale }>
                      Load
                    </Button>
                    <Button size="small" variant="contained" onClick={ () => loadColoring(activeSet, { play: true }) } disabled={ sets.stale }>
                      Load and play
                    </Button>
                  </Stack>
                </>
              )
            }
          </Stack>
        )
      }
    </Stack>
  )
}

MinimumSetsDetails.propTypes = {
  sets: PropTypes.object.isRequired,
  forcing: PropTypes.object.isRequired,
  loadColoring: PropTypes.func.isRequired,
}

export const FortsDetails = ({ forts, forcing, vertexCount, maximumLooped }) => {
  const result = forts.result?.defined ? forts.result : null
  const tooLarge = vertexCount > forts.maxVertices
  const isLooped = forcing.variantId === 'looped'

  if (!forts.definition) {
    return (
      <Alert severity="info">
        Forts aren&apos;t defined for { forcing.variant.label.toLowerCase() }. Choose another variant below the graph to see its forts.
      </Alert>
    )
  }

  return (
    <Stack spacing={ 1.25 }>
      <Typography variant="body2" color="text.secondary">
        A fort is a nonempty set F of vertices with this property: { forts.definition.definition } { forts.definition.testText }
      </Typography>

      {
        tooLarge && (
          <Alert severity="warning">
            Forts are computed for graphs on at most { forts.maxVertices } vertices; this graph has { vertexCount }.
          </Alert>
        )
      }

      {
        isLooped && vertexCount > 0 && (
          <Stack spacing={ 0.5 }>
            <Typography variant="body2" color="text.secondary">
              Looped vertices (shift-click a vertex on the graph, or tick it here):
            </Typography>
            <Stack direction="row" flexWrap="wrap">
              {
                [...Array(vertexCount).keys()].map(i => (
                  <FormControlLabel
                    key={ i }
                    control={
                      <Checkbox
                        size="small"
                        checked={ forts.loopedVertices.has(i) }
                        onChange={ () => forts.toggleLoopedVertex(i) }
                      />
                    }
                    label={ `${ i }` }
                  />
                ))
              }
            </Stack>
          </Stack>
        )
      }

      { forts.status === COMPUTE_STATUS.RUNNING && <LinearProgress /> }
      { forts.status === COMPUTE_STATUS.ERROR && <Alert severity="error">{ forts.error }</Alert> }
      { forts.status === COMPUTE_STATUS.CANCELLED && <Alert severity="info">Computation cancelled.</Alert> }

      {
        result && result.count === 0 && (
          <Typography variant="body1">This graph has no forts, so the empty set is already a forcing set.</Typography>
        )
      }

      {
        result && result.count > 0 && (
          <Stack spacing={ 0.75 }>
            <Typography variant="body1">
              Fort number: <strong>{ result.fortNumberExact ? '' : 'at least ' }{ result.fortNumber }</strong>
            </Typography>
            <Typography variant="body2" color="text.secondary">
              The fort number is the most forts with no vertex in common.
              { result.lowerBound !== null && ` It shows that every forcing set for this variant has at least ${ result.lowerBound } vertices.` }
            </Typography>
            <Typography variant="body2" color="text.secondary">
              { result.complete ? '' : 'At least ' }{ formatCount(result.count) } minimal fort{ result.count === 1 ? '' : 's' }
              { result.complete ? '' : ' (the search stopped at this many)' }.
            </Typography>
            {
              forts.stale && (
                <Typography variant="body2" color="warning.main">
                  These forts were computed for a different graph or variant. Recompute to refresh them.
                </Typography>
              )
            }
            <Stack direction="row" spacing={ 1 } alignItems="center" flexWrap="wrap">
              <Button size="small" startIcon={ <PreviousIcon /> } onClick={ forts.previousFort } disabled={ forts.fortIndex <= 0 }>
                Previous
              </Button>
              <Typography variant="body2">
                Fort { forts.fortIndex + 1 } of { formatCount(result.forts.length) }
              </Typography>
              <Button size="small" endIcon={ <NextIcon /> } onClick={ forts.nextFort } disabled={ forts.fortIndex >= result.forts.length - 1 }>
                Next
              </Button>
            </Stack>
            <Typography variant="body2">
              Fort: <strong>{ `{${ formatVertexSet(forts.activeFort) }}` }</strong>
            </Typography>
            <FormControlLabel
              control={ <Switch size="small" checked={ forts.showDisjointForts } onChange={ event => forts.setShowDisjointForts(event.target.checked) } /> }
              label="Ring a largest family of disjoint forts instead"
            />
            {
              forts.showDisjointForts && (
                <Typography variant="body2" color="text.secondary">
                  { result.disjointForts.map(fort => `{${ formatVertexSet(fort) }}`).join(', ') }
                </Typography>
              )
            }
          </Stack>
        )
      }

      {
        isLooped && (
          <Stack spacing={ 0.75 } sx={{ pt: 1, borderTop: 1, borderColor: 'divider' }}>
            <Typography variant="body2" color="text.secondary">
              The maximum looped zero forcing number is the largest looped forcing number over every choice of looped vertices.
            </Typography>
            {
              maximumLooped.workerSupported === false && (
                <Alert severity="warning">
                  This browser can&apos;t run this computation in the background (Web Workers are unavailable).
                </Alert>
              )
            }
            <Stack direction="row" spacing={ 1 } alignItems="center">
              {
                maximumLooped.status === COMPUTE_STATUS.RUNNING ? (
                  <Button size="small" color="warning" onClick={ maximumLooped.cancel }>Cancel</Button>
                ) : (
                  <Button
                    size="small"
                    variant="outlined"
                    onClick={ maximumLooped.compute }
                    disabled={ vertexCount === 0 || vertexCount > MAX_LOOP_VERTICES || maximumLooped.workerSupported === false }
                  >
                    Compute maximum looped
                  </Button>
                )
              }
              { maximumLooped.status === COMPUTE_STATUS.RUNNING && <CircularProgress size={ 14 } /> }
            </Stack>
            { maximumLooped.status === COMPUTE_STATUS.ERROR && <Alert severity="error">{ maximumLooped.error }</Alert> }
            {
              maximumLooped.result && !maximumLooped.stale && (
                <Typography variant="body2">
                  Maximum looped zero forcing number: <strong>{ maximumLooped.result.number }</strong>, reached by { maximumLooped.result.configurations.length } loop
                  configuration{ maximumLooped.result.configurations.length === 1 ? '' : 's' }, including {
                    maximumLooped.result.configurations.slice(0, 5).map(cfg => `{${ formatVertexSet(cfg.loopedVertices) }}`).join(', ')
                  }.
                </Typography>
              )
            }
          </Stack>
        )
      }
    </Stack>
  )
}

FortsDetails.propTypes = {
  forts: PropTypes.object.isRequired,
  forcing: PropTypes.object.isRequired,
  vertexCount: PropTypes.number.isRequired,
  maximumLooped: PropTypes.object.isRequired,
}

export const ComputationPanel = ({ analysisPanel }) => {
  const { graph } = useGraph()
  const setsAnalysis = graph.analysis.sets
  const nullityAnalysis = graph.analysis.nullity
  const fortsAnalysis = graph.analysis.forts
  const setsHeaderMeta = createAnalysisHeaderMeta(setsAnalysis)
  const nullityHeaderMeta = createAnalysisHeaderMeta(nullityAnalysis)
  const fortsHeaderMeta = createAnalysisHeaderMeta(fortsAnalysis)
  const vertexCount = graph.adjacencyMatrix.rows
  const [confirmingLargeSearch, setConfirmingLargeSearch] = useState(false)

  const computeSets = () => {
    if (vertexCount > LARGE_SEARCH_VERTICES) {
      setConfirmingLargeSearch(true)
      if (analysisPanel.expandedCard !== ANALYSIS_CARD_KEYS.MINIMUM_SETS) {
        analysisPanel.toggleExpandedCard(ANALYSIS_CARD_KEYS.MINIMUM_SETS)
      }
      return
    }
    setsAnalysis.compute()
  }

  return (
    <Stack spacing={ 1.5 } sx={{ width: '100%' }}>
      <Accordion
        disableGutters
        square={ false }
        expanded={ analysisPanel.expandedCard === ANALYSIS_CARD_KEYS.MINIMUM_SETS }
        onChange={ () => analysisPanel.toggleExpandedCard(ANALYSIS_CARD_KEYS.MINIMUM_SETS) }
      >
        <AccordionSummary expandIcon={ <ExpandMoreIcon /> }>
          <AnalysisAccordionHeader
            title="Forcing number and minimum sets"
            variantLabel={ formatVariantSummary(graph.forcing.variant, graph.forcing.params) }
            headerMeta={ setsHeaderMeta }
            computeLabel="Compute"
            onCompute={ computeSets }
            onCancel={ setsAnalysis.cancel }
            computeDisabled={ vertexCount === 0 }
          />
        </AccordionSummary>
        <AccordionDetails sx={{ pt: 0 }}>
          <Box
            ref={ node => analysisPanel.restoreScrollPosition(ANALYSIS_CARD_KEYS.MINIMUM_SETS, node) }
            onScroll={ analysisPanel.rememberScrollPosition(ANALYSIS_CARD_KEYS.MINIMUM_SETS) }
            sx={{ maxHeight: 420, overflowY: 'auto', pr: 0.5 }}
          >
            <Stack spacing={ 1.25 }>
              {
                confirmingLargeSearch && (
                  <Alert
                    severity="warning"
                    action={
                      <Stack spacing={ 0.5 }>
                        <Button
                          size="small"
                          color="inherit"
                          onClick={ () => {
                            setConfirmingLargeSearch(false)
                            setsAnalysis.compute()
                          } }
                        >
                          Compute anyway
                        </Button>
                        <Button size="small" color="inherit" onClick={ () => setConfirmingLargeSearch(false) }>
                          Not now
                        </Button>
                      </Stack>
                    }
                  >
                    This graph has { vertexCount } vertices. The search checks every set of each size until one
                    works, up to { formatCount(largestSubsetCount(vertexCount)) } sets for a single size, so it
                    may take a long time. You can cancel it at any point.
                  </Alert>
                )
              }
              <MinimumSetsDetails sets={ setsAnalysis } forcing={ graph.forcing } loadColoring={ graph.loadColoring } />
            </Stack>
          </Box>
        </AccordionDetails>
      </Accordion>

      <Accordion
        disableGutters
        square={ false }
        expanded={ analysisPanel.expandedCard === ANALYSIS_CARD_KEYS.VALUE }
        onChange={ () => analysisPanel.toggleExpandedCard(ANALYSIS_CARD_KEYS.VALUE) }
      >
        <AccordionSummary expandIcon={ <ExpandMoreIcon /> }>
          <AnalysisAccordionHeader
            title="Maximum nullity"
            variantLabel="lookup, up to 8 vertices"
            headerMeta={ nullityHeaderMeta }
            computeLabel="Compute"
            onCompute={ nullityAnalysis.compute }
            onCancel={ nullityAnalysis.cancel }
          />
        </AccordionSummary>
        <AccordionDetails sx={{ pt: 0 }}>
          <Stack spacing={ 1.25 }>
            { nullityAnalysis.status === COMPUTE_STATUS.ERROR && <Alert severity="error">{ nullityAnalysis.error }</Alert> }
            { nullityAnalysis.status === COMPUTE_STATUS.CANCELLED && <Alert severity="info">Computation cancelled.</Alert> }
            {
              nullityAnalysis.result && (
                <Stack spacing={ 0.5 }>
                  <Typography variant="body1">
                    { nullityAnalysis.result.label }: <strong>{ nullityAnalysis.result.value ?? 'not available' }</strong>
                  </Typography>
                  {
                    nullityAnalysis.result.unavailableReason && (
                      <Typography variant="body2" color="text.secondary">
                        { nullityAnalysis.result.unavailableReason }
                      </Typography>
                    )
                  }
                  {
                    nullityAnalysis.stale && (
                      <Typography variant="body2" color="warning.main">
                        The displayed result was computed for a different graph. Recompute to refresh it.
                      </Typography>
                    )
                  }
                </Stack>
              )
            }
            {
              !nullityAnalysis.result && nullityAnalysis.status === COMPUTE_STATUS.IDLE && (
                <Typography variant="body2" color="text.secondary">
                  Looked up from the hunnellm/maximum-nullity table for graphs on at most 8 vertices.
                </Typography>
              )
            }
          </Stack>
        </AccordionDetails>
      </Accordion>

      <Accordion
        disableGutters
        square={ false }
        expanded={ analysisPanel.expandedCard === ANALYSIS_CARD_KEYS.LOOP }
        onChange={ () => analysisPanel.toggleExpandedCard(ANALYSIS_CARD_KEYS.LOOP) }
      >
        <AccordionSummary expandIcon={ <ExpandMoreIcon /> }>
          <AnalysisAccordionHeader
            title="Forts"
            variantLabel={ formatVariantSummary(graph.forcing.variant, graph.forcing.params) }
            headerMeta={ fortsHeaderMeta }
            computeLabel="Compute"
            onCompute={ fortsAnalysis.compute }
            onCancel={ fortsAnalysis.cancel }
            computeDisabled={ !fortsAnalysis.definition || vertexCount === 0 || vertexCount > fortsAnalysis.maxVertices }
          />
        </AccordionSummary>
        <AccordionDetails sx={{ pt: 0 }}>
          <Box
            ref={ node => analysisPanel.restoreScrollPosition(ANALYSIS_CARD_KEYS.LOOP, node) }
            onScroll={ analysisPanel.rememberScrollPosition(ANALYSIS_CARD_KEYS.LOOP) }
            sx={{ maxHeight: 420, overflowY: 'auto', pr: 0.5 }}
          >
            <FortsDetails
              forts={ fortsAnalysis }
              forcing={ graph.forcing }
              vertexCount={ vertexCount }
              maximumLooped={ graph.analysis.maximumLooped }
            />
          </Box>
        </AccordionDetails>
      </Accordion>
    </Stack>
  )
}

ComputationPanel.propTypes = {
  analysisPanel: PropTypes.shape({
    expandedCard: PropTypes.string,
    rememberScrollPosition: PropTypes.func.isRequired,
    restoreScrollPosition: PropTypes.func.isRequired,
    toggleExpandedCard: PropTypes.func.isRequired,
  }).isRequired,
}
