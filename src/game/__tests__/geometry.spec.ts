import { describe, expect, it } from 'vitest'
import {
  circleHitsWave,
  clampToCircle,
  clampToOctagon,
  insideOctagon,
  octagonSupport,
  segmentCrossesWave,
  solidIntervals,
  toWaveLocal,
  travelToExit,
  vec,
  waveLag,
  wavePieces,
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

describe('vague en escalier', () => {
  // 4 croissants droits de 5 m, le côté +u en tête (u = -x : à gauche), 1 m de retrait par marche.
  const stairs: WaveShape = { ...wave(), thickness: 2, piece: 5, step: 1 }

  it('cale le croissant de tête sur le centre de la vague, les autres en retrait', () => {
    expect(wavePieces(stairs).map((p) => [p.u0, p.u1, p.shift])).toEqual([
      [-10, -5, -3],
      [-5, 0, -2],
      [0, 5, -1],
      [5, 10, 0],
    ])
    expect(waveLag(stairs)).toBe(3)
    expect(waveLag({ ...stairs, step: -1, bend: 0.5 })).toBe(3.5)
  })

  it('touche chaque marche à sa hauteur', () => {
    expect(circleHitsWave(vec(-7.5, 0), 0.5, stairs)).toBe(true)
    expect(circleHitsWave(vec(7.5, 0), 0.5, stairs)).toBe(false)
    expect(circleHitsWave(vec(7.5, -3), 0.5, stairs)).toBe(true)
    expect(toWaveLocal(vec(7.5, -3), stairs).v).toBeCloseTo(0)
  })

  it('touche au coin de la marche voisine, plus avancée', () => {
    // Centre en face d'une marche en retrait (u = 4.8), mais le bord du cercle atteint la marche de tête.
    expect(circleHitsWave(vec(-4.8, 0.8), 0.5, stairs)).toBe(true)
    expect(circleHitsWave(vec(-4.2, 0.8), 0.5, stairs)).toBe(false)
  })

  it('suit les marches pour un Blink à travers la vague', () => {
    expect(segmentCrossesWave(vec(7.5, 1), vec(7.5, -6), stairs)).toBe(true)
    expect(segmentCrossesWave(vec(7.5, 1), vec(7.5, -1), stairs)).toBe(false)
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
    // Avec un retrait (pointes, marches), la vague va plus loin pour que sa fin sorte aussi.
    expect(travelToExit(vec(0, -42), vec(0, 1), 40, 2, 3)).toBe(40 + 1 + 3 + 1 + 42)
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
