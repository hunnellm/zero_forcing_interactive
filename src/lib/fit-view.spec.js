import { describe, expect, it } from 'vitest'
import { DEFAULT_FIT_PADDING, MIN_VISIBLE_HEIGHT, fitPadding, fitView, nodeMargin } from './fit-view'

const zero = { side: 0, top: 0, bottom: 0 }

// Screen position of graph point p under camera c on a w x h canvas.
const toScreen = (c, p, w, h) => ({ x: (p.x - c.x) * c.k + w / 2, y: (p.y - c.y) * c.k + h / 2 })

describe('fitView', () => {
  it('returns null when nothing is placed', () => {
    expect(fitView({ points: [], margin: zero, width: 800, height: 600 })).toBe(null)
    expect(fitView({ points: [{ x: NaN, y: 0 }], margin: zero, width: 800, height: 600 })).toBe(null)
  })

  it('matches a plain fit when nothing covers the canvas', () => {
    const view = fitView({ points: [{ x: -10, y: -5 }, { x: 10, y: 5 }], margin: zero, width: 440, height: 240, padding: 20 })
    expect(view).toEqual({ x: 0, y: 0, k: 20 })
  })

  it('keeps every vertex, with its label, above the control bar', () => {
    const points = [{ x: -50, y: -120 }, { x: 80, y: 40 }, { x: 0, y: 200 }, { x: -30, y: 10 }]
    const margin = nodeMargin(4, true)
    for (const [width, height, inset] of [[1200, 800, 150], [600, 900, 260], [390, 700, 300], [1400, 500, 140]]) {
      const view = fitView({ points, margin, width, height, bottomInset: inset, padding: 20 })
      for (const p of points) {
        const top = toScreen(view, { x: p.x, y: p.y - margin.top }, width, height)
        const bottom = toScreen(view, { x: p.x, y: p.y + margin.bottom }, width, height)
        expect(top.y).toBeGreaterThanOrEqual(20 - 1e-6)
        expect(bottom.y).toBeLessThanOrEqual(height - inset - 20 + 1e-6)
        expect(top.x).toBeGreaterThanOrEqual(20 - margin.side * view.k - 1e-6)
        expect(top.x).toBeLessThanOrEqual(width - 20 + margin.side * view.k + 1e-6)
      }
      // The drawing is centred in the visible part, not in the whole canvas.
      const centre = toScreen(view, { x: 0, y: (points[0].y - margin.top + 200 + margin.bottom) / 2 }, width, height)
      expect(centre.y).toBeCloseTo((height - inset) / 2, 6)
    }
  })

  it('ignores the bar when it would leave almost no room', () => {
    const view = fitView({ points: [{ x: 0, y: 0 }, { x: 0, y: 10 }], margin: zero, width: 300, height: 200, bottomInset: 200 - 2 * 20 - MIN_VISIBLE_HEIGHT + 1, padding: 20 })
    expect(view.y).toBe(5)
  })

  it('handles a single vertex', () => {
    const view = fitView({ points: [{ x: 3, y: 4 }], margin: nodeMargin(4, false), width: 800, height: 600, bottomInset: 100 })
    expect(Number.isFinite(view.k)).toBe(true)
    expect(view.x).toBe(3)
  })

  it('keeps the drawing a little zoomed out on a phone', () => {
    expect(fitPadding(1280, 800, false)).toBe(DEFAULT_FIT_PADDING)
    expect(fitPadding(390, 700, true)).toBe(47)
    expect(fitPadding(200, 150, true)).toBe(32)
    const points = [{ x: -10, y: -10 }, { x: 10, y: 10 }]
    const plain = fitView({ points, margin: zero, width: 390, height: 700, padding: DEFAULT_FIT_PADDING })
    const phone = fitView({ points, margin: zero, width: 390, height: 700, padding: fitPadding(390, 700, true) })
    expect(phone.k).toBeLessThan(plain.k)
  })
})
