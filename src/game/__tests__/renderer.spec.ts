import { describe, expect, it } from 'vitest'
import { PLAYER_RADIUS } from '../engine'
import { computeView, PLAYER_ICON_RADIUS, playerIconRadius } from '../renderer'

describe('taille du personnage à l’écran', () => {
  it('fait 2 m de large, quelle que soit la taille de la fenêtre', () => {
    const sizes: [number, number][] = [
      [1600, 1000],
      [1200, 800],
      [900, 700],
    ]
    for (const [w, h] of sizes) {
      const view = computeView(w, h, 40)
      expect((2 * playerIconRadius(view)) / view.scale).toBeCloseTo(2)
    }
    expect(PLAYER_ICON_RADIUS * 2).toBe(2)
  })

  it('reste plus large que la hitbox', () => {
    expect(PLAYER_ICON_RADIUS).toBeGreaterThan(PLAYER_RADIUS)
  })

  it('garde quelques pixels sur un tout petit écran', () => {
    expect(playerIconRadius(computeView(200, 150, 40))).toBe(4)
  })
})
