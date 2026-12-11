# Zero Forcing on Graphs

This application aims to be an interface to allow the creation of and interaction with graphs.

# Features

## Coloring interaction

Click nodes to color or uncolor them. Hold **CTRL / ⌘** while clicking to also toggle all
neighbors of the clicked node. **Shift-click** a node to add or remove a loop on it (used by the
looped variant).

## Variants

The **Variant** dropdown above the canvas picks the forcing rule, and the line under it describes
the rule. The same choice drives the step-through controls, the **Forcing number and minimum
sets** card and the **Forts** card, so what you step through is always the rule that was analyzed.

| Variant | Parameters |
| --- | --- |
| Zero forcing | |
| PSD zero forcing | |
| Skew zero forcing | |
| Looped zero forcing (loops from shift-click) | |
| k-forcing | k |
| Power domination | |
| Transmission forcing | α (transmit fraction), β (fill threshold) |
| Fault-tolerant zero forcing | k (number of faults) |
| Bounded chain, simultaneous | r (chain length bound) |
| Bounded chain, sequential | r (chain length bound) |

Hover the dropdown to see a one-line description of the selected rule. Out-of-range parameter
values are clamped, and the field says which value is used.

### Stepping

- **Step** applies one round of the rule. For **Bounded chain, sequential**, forces happen one at a
  time, so **Step** opens a menu of the forces available now and you pick one.
- **Play / Pause** repeats steps until nothing changes. For the sequential rule, Play first finds
  an order of forces that colors every vertex from the current state, then plays it.
- **Step back** undoes the last step, and **Reset** clears the coloring and the history.
- Editing the coloring by hand restarts the process from the new coloring.
- The edges used by the last step are highlighted. Weighted rules (transmission and the bounded
  chain rules) show each vertex's weight next to its label.

## On-demand computation

The right-side **Analysis** panel holds three cards. Each card shows its status, a **Stale**
marker when the graph or variant changed after the result was computed, the elapsed time, and a
**Compute** / **Cancel** button. Results are cached for the session by graph, variant and
parameters.

All computations run in your browser in a background Web Worker, so the page stays responsive and
no server is needed.

### Forcing number and minimum sets

Computes the forcing number of the selected variant and every minimum forcing set, grouped into
orbits under the automorphism group of the graph.

- **Previous / Next** step through one representative per orbit (`Orbit i of N`, with the orbit's
  size). The active set is highlighted on the graph.
- Turn on **Step through the whole orbit** to step through every set in the current orbit.
- **Load** colors the active set on the graph, and **Load and play** also plays the rule from it.
- The card shows the order of the automorphism group. If the search stores too many sets, it says
  how many were found and how many are shown.

These searches are exponential. Above 24 vertices the card asks before it starts, with an estimate
of how many sets the search may check. While it runs, a progress bar shows the set size being
checked and how many sets have been tried, and **Cancel** stops it.

### Maximum nullity

Uses the exact graph6 lookup from `hunnellm/maximum-nullity`, which covers graphs on at most 8
vertices. For a larger graph the card says the value is not available.

### Forts

Computes the minimal forts of the selected variant, how many there are, and the fort number (the
most forts with no vertex in common). For a monotone rule, a fort is a nonempty set F such that
coloring every vertex outside F forces nothing into F.

| Variant | A nonempty set F is a fort when | Forcing sets are the sets S that |
| --- | --- | --- |
| Zero forcing | no vertex outside F has exactly one neighbor in F | meet every fort |
| PSD | no vertex outside F has exactly one neighbor in any one component of G[F] | meet every fort |
| Skew | no vertex of G has exactly one neighbor in F | meet every fort |
| Looped | as skew, with a looped vertex counting itself as a neighbor | meet every fort |
| k-forcing | no vertex outside F has between 1 and k neighbors in F | meet every fort |
| Power domination | zero forcing forts | have N[S] meeting every fort |
| Fault-tolerant (k faults) | zero forcing forts | have at least k + 1 vertices in every fort |

For the first five, the fort number is a lower bound on the forcing number; for fault-tolerant
forcing, (k + 1) times the fort number is. Transmission and the bounded chain rules have no fort
definition, and the card says so.

- **Previous / Next** step through the minimal forts, smallest first, and ring the active fort on
  the graph.
- **Ring a largest family of disjoint forts instead** shows the forts behind the fort number.
- With the looped variant, the card also lists the looped vertices and can compute the maximum
  looped zero forcing number over every loop configuration.

Forts are computed for graphs on at most 20 vertices.

## Draw Graph Mode

Click the **pencil icon (✏)** in the toolbar to enter Draw Graph mode.

- Click the canvas background to add a new isolated node.
- Click a node to select it as an edge source (highlighted with a secondary-colour ring).
- Click a second node to connect them with an edge.
- Click the selected source node again to cancel the selection.
- **Double-click a node** to delete it and all its incident edges.

Click the pencil icon again to return to normal coloring interaction.

The underlying adjacency matrix is updated automatically, so a newly drawn graph can be
inspected or exported via the **Generate Graph** tab in the right-side panel.

# Development

## Prerequisites

- Node 18.0.0
- NPM 8.6.0

Install dependencies with `npm i`. Start a local development server with `npm start`.

## How the analysis runs

- `src/lib/engine/` — one forcing engine for every variant: the variant registry
  (`variants.js`), the rules (`rules.js`), step-through helpers (`stepping.js`), automorphisms
  and orbits (`automorphisms.js`), the minimum-set search (`minimum-sets.js`) and the forts of
  each variant (`forts.js`).
- `src/lib/forcing/compute-core.js` — the maximum looped algorithm (with the original loop fort
  and blocking-set algorithms), a JS port of `python/loop_zf.py`.
- `src/lib/forcing-analysis-worker.js` and `src/workers/forcing.worker.js` — Web Workers that run
  the searches with progress and cooperative cancellation.

The `python/` folder is no longer used by the app. It stays in the repository as the reference
implementation that `compute-core.test.js` checks against (that test needs `python3`).

## Graph input

The graph input panel supports two modes:
- **Adjacency Matrix** (existing behavior)
- **graph6 String**

Select the mode in the Matrix tab, paste your input, then click **Generate Graph**.

Example graph6 input:
- `Dhc` (cycle graph on 5 vertices)

## Download / Export

### Download as PNG

Click the **download icon (⬇)** in the toolbar to save the current canvas view as a `.png` file.

### Download as TikZ (.tex)

Click the **code icon (`</>`)** in the toolbar to export the current graph as a TikZ picture
saved to `graph.tex`.

The exported file contains a `tikzpicture` environment with:

- One `\node` per vertex, positioned to reflect the on-screen layout (y-axis inverted for TikZ).
- `fill=filledcolor` applied to any colored (filled) nodes; `fill=white` for uncolored nodes.
- `\definecolor{filledcolor}{HTML}{…}` definitions at the top so the file compiles standalone.
- LaTeX-safe escaping of any special characters in node labels.

Include the file in a LaTeX document with:

```latex
\usepackage{tikz}
\input{graph.tex}
```

or compile it directly using the `standalone` document class.

## Testing

Run the test suite with:

```
npm test
```

Tests cover:
- `src/lib/engine/engine.spec.js` (Vitest) — every variant against brute-force reference
  implementations, automorphism orbits, the minimum-set search, and the step-through helpers
- `src/lib/engine/forts.spec.js` (Vitest) — for every variant with forts, a set passes the fort
  test exactly when the rule says it forces, on small and random graphs
- `src/lib/graph6.test.js` — graph6 string parser
- `src/lib/matrix-utils.test.js` — adjacency-matrix mutation helpers
- `src/lib/tikz.test.js` — TikZ export utility
- `src/components/analysis-panel-state.test.js` — persisted drawer state and accordion helpers
- `src/components/computation-panel.test.js` — card header status, summaries and progress text
- `src/lib/forcing-analysis.test.js` — cache keys, maximum nullity and variant results
- `src/lib/forcing/compute-core.test.js` — fort, blocking-set and maximum looped algorithms,
  including parity with `python/loop_zf.py`
- `src/workers/forcing.worker.test.js` — worker message protocol, cancellation and timeout
- `src/lib/api.test.js` — the worker client: errors, cancellation, missing worker and crash recovery
- `src/index.test.js` — guard that `src/index.js` and `src/workers/forcing.worker.js` import the
  `regenerator-runtime` polyfill
