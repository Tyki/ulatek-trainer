import { describe, expect, it } from 'vitest'
import {
  cloneSettings,
  DEFAULT_SETTINGS,
  diffSettings,
  MAGE_PRESETS,
  MAX_CAMERA_DISTANCE,
  mergeSettings,
  OFFERED_PATTERNS,
  YARD,
} from '../settings'

describe('unités', () => {
  it('course de base et Blink en vrais mètres (7 yards/s, 20 yards)', () => {
    expect(DEFAULT_SETTINGS.moveSpeed).toBeCloseTo(7 * YARD, 1)
    expect(MAGE_PRESETS.blink.distance).toBeCloseTo(20 * YARD, 1)
    expect(MAGE_PRESETS.shimmer.distance).toBeCloseTo(20 * YARD, 1)
  })
})

describe('sauvegarde des réglages', () => {
  it("n'enregistre rien quand tout est par défaut", () => {
    expect(diffSettings(cloneSettings(DEFAULT_SETTINGS))).toEqual({})
  })

  it("n'enregistre que ce qui a changé, et le relit à l'identique", () => {
    const s = cloneSettings(DEFAULT_SETTINGS)
    s.arenaRadius = 45
    s.mage.enabled = true
    s.mage.keyCode = 'KeyQ'
    const diff = diffSettings(s)
    expect(diff).toEqual({ arenaRadius: 45, mage: { enabled: true, keyCode: 'KeyQ' } })
    expect(mergeSettings(JSON.parse(JSON.stringify(diff)))).toEqual(s)
  })
})

describe('patterns proposés', () => {
  it('ne propose pour l’instant que la phase 1', () => {
    expect(OFFERED_PATTERNS).toEqual(['p1'])
  })

  it('ramène à la phase 1 un pattern enregistré qui n’est plus proposé', () => {
    expect(mergeSettings({ pattern: 'p3gaps' }).pattern).toBe('p1')
    expect(mergeSettings({ pattern: 'blinkWall' }).pattern).toBe('p1')
    expect(mergeSettings({ pattern: 'inconnu' }).pattern).toBe('p1')
  })
})

describe('caméra 3D', () => {
  it('ramène à 35 m une distance enregistrée plus grande', () => {
    expect(MAX_CAMERA_DISTANCE).toBe(35)
    expect(mergeSettings({ cameraDistance: 80 }).cameraDistance).toBe(35)
    expect(mergeSettings({ cameraDistance: 20 }).cameraDistance).toBe(20)
  })
})
