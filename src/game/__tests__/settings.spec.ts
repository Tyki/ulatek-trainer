import { describe, expect, it } from 'vitest'
import { cloneSettings, DEFAULT_SETTINGS, diffSettings, MAGE_PRESETS, mergeSettings, YARD } from '../settings'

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
