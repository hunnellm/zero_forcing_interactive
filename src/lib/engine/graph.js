/**
 * graph.js - the compact graph representation every forcing rule in
 * src/lib/engine works on.
 *
 * Built once per computation from adjacency rows (plain arrays or typed
 * arrays such as ml-matrix's Float64Array rows). Self-loops in the matrix are
 * ignored: loops for looped forcing are passed separately as a parameter, so
 * the same graph can be analysed under different loop configurations.
 */

export const makeGraph = rows => {
  const n = rows ? rows.length : 0
  const adj = new Uint8Array(n * n)
  const nbrs = new Array(n)
  for (let i = 0; i < n; i += 1) {
    const row = rows[i]
    const list = []
    for (let j = 0; j < n; j += 1) {
      if (i !== j && (row[j] === 1 || rows[j][i] === 1)) {
        adj[i * n + j] = 1
        list.push(j)
      }
    }
    nbrs[i] = Int32Array.from(list)
  }
  return { n, adj, nbrs }
}

export const isAdjacent = (graph, u, v) => graph.adj[u * graph.n + v] === 1

// Connected components of the subgraph induced by the vertices where
// `inSubgraph[v]` is truthy. Returns an Int32Array with the component index
// of each such vertex (and -1 elsewhere) plus the component count.
export const inducedComponents = (graph, inSubgraph) => {
  const { n, nbrs } = graph
  const component = new Int32Array(n).fill(-1)
  const stack = []
  let count = 0
  for (let start = 0; start < n; start += 1) {
    if (!inSubgraph[start] || component[start] !== -1) continue
    component[start] = count
    stack.push(start)
    while (stack.length > 0) {
      const v = stack.pop()
      const list = nbrs[v]
      for (let index = 0; index < list.length; index += 1) {
        const w = list[index]
        if (inSubgraph[w] && component[w] === -1) {
          component[w] = count
          stack.push(w)
        }
      }
    }
    count += 1
  }
  return { component, count }
}
