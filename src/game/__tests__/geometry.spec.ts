import { describe, expect, it } from 'vitest'
import {
  circleHitsWave,
  clampToCircle,
  clampToOctagon,
  insideOctagon,
  octagonSupport,
  segmentCrossesWave,
  solidIntervals,
  travelToExit,
  vec,
  type WaveShape,
} from '../geometry'

// Vague horizontale qui descend : u = -x (perp de (0,1) = (-1,0)), v = y
const wave = (gaps: WaveShape['gaps'] = []): WaveShape => ({
  center: vec(0, 0),
  dir: vec(0, 1),
  length: 20,
  thickness: 2,
  gaps,
})

describe('circleHitsWave', () => {
  it('touche un joueur dans la ligne', () => {
    expect(circleHitsWave(vec(3, 0.5), 0.5, wave())).toBe(true)
  })

  it('ne touche pas devant ou derrière la ligne', () => {
    expect(circleHitsWave(vec(0, 2.1), 0.5, wave())).toBe(false)
    expect(circleHitsWave(vec(0, -2.1), 0.5, wave())).toBe(false)
  })

  it('ne touche pas au-delà des extrémités', () => {
    expect(circleHitsWave(vec(11, 0), 0.5, wave())).toBe(false)
  })

  it('épargne un joueur entièrement dans un trou, pas un joueur à cheval', () => {
    const gaps = [{ from: -2, to: 2 }]
    expect(circleHitsWave(vec(0, 0), 0.5, wave(gaps))).toBe(false)
    expect(circleHitsWave(vec(1.8, 0), 0.5, wave(gaps))).toBe(true)
  })
})

describe('croissants', () => {
  // Un seul croissant de 20 m, pointes reculées de 1.2 m
  const crescent: WaveShape = { ...wave(), thickness: 3, bend: 1.2, piece: 20 }

  it('touche devant au centre du croissant', () => {
    expect(circleHitsWave(vec(0, 1.4), 0.5, crescent)).toBe(true)
  })

  it('épargne le même point devant une pointe, qui est en retrait', () => {
    expect(circleHitsWave(vec(-9.9, 1.4), 0.5, crescent)).toBe(false)
    expect(circleHitsWave(vec(-9.9, -2.4), 0.5, crescent)).toBe(true)
  })
})

describe('segmentCrossesWave', () => {
  it('détecte une traversée complète', () => {
    expect(segmentCrossesWave(vec(0, 5), vec(0, -5), wave())).toBe(true)
  })

  it('ignore un segment qui reste du même côté', () => {
    expect(segmentCrossesWave(vec(0, 5), vec(4, 3), wave())).toBe(false)
  })

  it('ignore un passage par un trou ou hors de la ligne', () => {
    expect(segmentCrossesWave(vec(0, 5), vec(0, -5), wave([{ from: -1, to: 1 }]))).toBe(false)
    expect(segmentCrossesWave(vec(15, 5), vec(15, -5), wave())).toBe(false)
  })
})

describe('utilitaires', () => {
  it('découpe une vague autour de ses trous', () => {
    expect(solidIntervals(20, [{ from: -2, to: 2 }])).toEqual([
      [-10, -2],
      [2, 10],
    ])
    expect(solidIntervals(20, [])).toEqual([[-10, 10]])
  })

  it('calcule la distance pour traverser toute la plateforme', () => {
    expect(travelToExit(vec(0, -42), vec(0, 1), 40, 2)).toBe(40 + 1 + 1 + 42)
  })

  it('a des côtés plats au nord, au sud, à l’est et à l’ouest', () => {
    expect(octagonSupport(vec(0, 1), 40)).toBeCloseTo(40)
    expect(octagonSupport(vec(1, 0), 40)).toBeCloseTo(40)
    // Les coins (en diagonale) sont plus loin que les côtés plats.
    expect(octagonSupport(vec(Math.SQRT1_2, Math.SQRT1_2), 40)).toBeCloseTo(40)
    expect(octagonSupport(vec(Math.cos(Math.PI / 8), Math.sin(Math.PI / 8)), 40)).toBeCloseTo(
      40 / Math.cos(Math.PI / 8),
    )
  })

  it('garde un point dans l’octogone', () => {
    const north = clampToOctagon(vec(0, 50), 40)
    expect(north.x).toBeCloseTo(0)
    expect(north.y).toBeCloseTo(40)
    expect(clampToOctagon(vec(3, 4), 40)).toEqual(vec(3, 4))
    const corner = clampToOctagon(vec(60, 60), 40)
    expect(insideOctagon(corner, 40)).toBe(true)
    // Un point dans le cercle inscrit mais hors du coin d'un carré reste dedans
    expect(insideOctagon(vec(30, 30), 40)).toBe(false)
    expect(insideOctagon(vec(27, 27), 40)).toBe(true)
  })

  it('garde un point dans le cercle', () => {
    expect(clampToCircle(vec(0, 50), 40)).toEqual(vec(0, 40))
    expect(clampToCircle(vec(3, 4), 40)).toEqual(vec(3, 4))
  })
})
